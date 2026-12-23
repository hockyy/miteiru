"""Fast tests for the manual workflow, with no GPU or model required."""
import bz2
from contextlib import redirect_stdout
from dataclasses import replace
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import continual as loop
from weights import write_metadata


class RoundTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.nmt = Path(temp.name)
        local = patch.object(loop, "PROFILE", replace(loop.PROFILES["ja"], nmt=self.nmt))
        local.start()
        self.addCleanup(local.stop)
        self.path = loop.PROFILE.home
        self.path.mkdir()

    def profile(self, lang):
        return patch.object(loop, "PROFILE", replace(loop.PROFILES[lang], nmt=self.nmt))

    def test_profiles_keep_history_replay_and_worker_arguments_separate(self):
        for lang, tag, argument, pack, count in (
            ("ja", "", [], "ja", 90),
            ("yue", ">>yue_Hant<<", ["--yue"], "yue", 40),
            ("zh-CN", ">>cmn_Hans<<", ["--zh-CN"], "zh", 30),
        ):
            with self.profile(lang):
                profile = loop.PROFILE
                self.assertEqual(loop.history(), [])
                self.assertEqual(profile.tag, tag)
                self.assertEqual(profile.worker_args, argument)
                self.assertEqual(profile.pack_id, f"translation-en-{pack}-win-x64")
                self.assertEqual(len(profile.anchors()), 18)
                self.assertEqual(len(profile.regression()), count)
                replay = loop.rehearse([])
                self.assertTrue(set(profile.anchors()) <= set(replay))
                self.assertFalse({loop.key(s.split("\t")[0]) for s in replay}
                                 & {loop.key(s.split("\t")[0]) for s in profile.regression()})
                for row in profile.anchors():
                    self.assertTrue(loop.target_matches(row.split("\t")[1]), row)
                folder = profile.home / "round-000001"
                folder.mkdir(parents=True)
                # Old Japanese states have no lang key.
                loop.save(folder / "state.json", {} if lang == "ja" else {"lang": lang})
                self.assertEqual(loop.history()[0][0], folder)
        with self.profile("zh-CN"):
            loop.save(loop.PROFILE.home / "round-000001/state.json", {"lang": "yue"})
            with self.assertRaisesRegex(ValueError, "another language"):
                loop.history()

    def test_chinese_script_and_worker_guards(self):
        for lang, valid, wrong in (("yue", "你食咗飯未呀？", "你吃饭了吗？"), ("zh-CN", "你吃饭了吗？", "你食咗飯未呀？")):
            with self.profile(lang):
                self.assertTrue(loop.target_matches(valid))
                for target in (wrong, "食べた？", "no target"):
                    self.assertFalse(loop.target_matches(target))
                worker = loop.PROFILE.worker
                worker.parent.mkdir(parents=True)
                worker.write_bytes(b"worker")
                (worker.parent / "worker.sha256").write_text(loop.digest(worker) + "\n", "utf-8")
                loop.verified_worker()
                worker.write_bytes(b"changed")
                with self.assertRaisesRegex(ValueError, "worker"):
                    loop.verified_worker()

    def test_version_status_refuses_a_swapped_tokenizer(self):
        with self.profile("zh-CN"):
            root = loop.PROFILE.seed
            checkpoint, model = root / "checkpoint", root / "model"
            for folder in (checkpoint, model):
                folder.mkdir(parents=True)
                (folder / "source.spm").write_bytes(b"source")
                (folder / "target.spm").write_bytes(b"target")
            (checkpoint / "model.safetensors").write_bytes(b"fp")
            for name in ("config.json", "shared_vocabulary.json", "model.bin"):
                (model / name).write_bytes(b"int8")
            version = write_metadata(checkpoint, model, "zh-CN")["version"]
            response = io.StringIO()
            with redirect_stdout(response):
                loop.status([])
            self.assertEqual(json.loads(response.getvalue())["version"], version)
            (model / "target.spm").write_bytes(b"wrong")
            with self.assertRaises(ValueError):
                loop.verify_parent([])

    def test_weight_version_links_native_export_to_parent_without_rewriting_tensors(self):
        with self.profile("yue"):
            root = loop.PROFILE.seed
            checkpoint, model, parent = root / "checkpoint", root / "model", root / "previous"
            for folder in (checkpoint, model, parent):
                folder.mkdir(parents=True)
            for folder in (checkpoint, model):
                (folder / "source.spm").write_bytes(b"source")
                (folder / "target.spm").write_bytes(b"target")
            for name in ("config.json", "shared_vocabulary.json", "model.bin"):
                (model / name).write_bytes(name.encode())
            (checkpoint / "model.safetensors").write_bytes(b"new")
            (parent / "model.safetensors").write_bytes(b"old")
            with self.assertRaises(ValueError):
                write_metadata(checkpoint, model, "yue", epoch=4, round_number=2)
            info = write_metadata(checkpoint, model, "yue", epoch=4, round_number=2, parent=parent)
            self.assertEqual(info["parentCheckpointSha256"], loop.digest(parent / "model.safetensors"))
            self.assertEqual(info["version"], "r2-e4-" + loop.digest(model / "model.bin")[:8])
            self.assertEqual((checkpoint / "model.safetensors").read_bytes(), b"new")
            self.assertEqual(loop.verify_weights(root), info)
            with self.profile("zh-CN"), self.assertRaises(ValueError):
                loop.verify_weights(root)
            (checkpoint / "model.safetensors").write_bytes(b"other")
            with self.assertRaises(ValueError):
                loop.verify_weights(root)

    def test_cantonese_reserves_only_credited_tatoeba_targets(self):
        with self.profile("yue"):
            model = loop.PROFILE.seed / "model"
            model.mkdir(parents=True)
            (model / "NOTICE.txt").write_text("No external training pairs.", "utf-8")
            self.assertEqual(list(loop.credited_prompts()), [])
            (model / "NOTICE.txt").write_text("See Tatoeba.tsv", "utf-8")
            with self.assertRaises(FileNotFoundError):
                list(loop.credited_prompts())
            loop.write_rows(model / "Tatoeba.tsv", [("id", "name"), ("123", "author")])
            archive = self.nmt / "yue/tatoeba/eng_sentences_detailed.tsv.bz2"
            archive.parent.mkdir(parents=True)
            with bz2.open(archive, "wt", encoding="utf-8") as stream:
                stream.write("567\teng\tUnused.\tuser\n123\teng\tTraining pair!\tuser\n")
            self.assertEqual(list(loop.credited_prompts()), ["trainingpair"])

    def test_reservations_include_old_tests_and_normalized_variants(self):
        keys = loop.reserved([(self.path, {"reserved": ["ournewphrase"]})])
        self.assertIn(loop.key("ＯＵＲ new phrase!"), keys)
        for file in ("dev", "paraphrases", "unseen", "corrections"):
            line = loop.lines(loop.compare.DATA / f"{file}.tsv")[0]
            self.assertIn(loop.key(line.split("\t")[0]), keys)

    def test_only_reviewed_corrections_make_training_pairs(self):
        loop.write_rows(self.path / "review.tsv", [
            (1, "I'm fine.", "大丈夫だよ。", "平気だよ。"),
            (2, "Hold on.", "持ってよ。", "待って。"),
            (3, "That's right.", "右だね。", "そうだね。"),
            (4, "Here.", "ここ。", "はい。")])
        votes = self.path / "decisions.tsv"
        loop.write_rows(votes, [(1, "ok"), (2, "fix"), (3, "fix", "その通り。"), (4, "skip")])
        self.assertEqual(loop.corrections(self.path, votes),
                         [("Hold on.", "待って。"), ("That's right.", "その通り。")])
        for invalid in ([(1, "fix")], [(1, "fix"), (1, "ok"), (3, "ok"), (4, "skip")],
                        [(1, "fix", "大丈夫だよ。"), (2, "ok"), (3, "ok"), (4, "skip")]):
            loop.write_rows(votes, invalid)
            with self.assertRaises(ValueError):
                loop.corrections(self.path, votes)

    def test_no_errors_skips_training(self):
        loop.write_rows(self.path / "review.tsv", [(1, "Hello!", "やあ！", "こんにちは！")])
        votes = self.path / "decisions.tsv"
        loop.write_rows(votes, [(1, "ok")])
        with patch.object(loop.subprocess, "run") as train:
            for modal in (False, True):
                loop.fit(self.path, {}, loop.PROFILE.seed, [], votes, modal=modal)
            train.assert_not_called()
        self.assertEqual(loop.read(self.path / "state.json")["stage"], "skipped")

    def test_modal_requires_explicit_opt_in_on_each_train_invocation(self):
        loop.write_rows(self.path / "review.tsv", [(1, "Hold on.", "持ってよ。", "待って。")])
        votes = self.path / "decisions.tsv"
        loop.write_rows(votes, [(1, "fix")])
        for options in ({}, {"modal": True}, {}):
            with patch.object(loop, "check_pairs"), patch.object(loop, "reserved", return_value=set()), \
                    patch.object(loop.subprocess, "run", side_effect=InterruptedError) as train, \
                    self.assertRaises(InterruptedError):
                loop.fit(self.path, {}, loop.PROFILE.seed, [], votes, **options)
            train.assert_called_once()
            self.assertEqual("--modal" in train.call_args.args[0], bool(options))
            self.assertEqual(train.call_args.kwargs["timeout"], 1800 if options else 900)

    def test_corrupted_replay_refused(self):
        tsv = self.path / "fixes.tsv"
        tsv.write_text("Wait!\t待って！\n", "utf-8")
        runs = [(self.path, dict(fixes=1, stage="rejected", inputs={"fixes.tsv": loop.digest(tsv)}))]
        self.assertIn("Wait!\t待って！", loop.rehearse(runs))
        tsv.write_text("Replaced\t別の文\n", "utf-8")
        with self.assertRaises(ValueError):
            loop.rehearse(runs)

    def test_swapped_accepted_weights_stop_the_next_round(self):
        path = self.path / "round-000001"
        for folder in (loop.PROFILE.seed, path / "candidate"):
            (folder / "model").mkdir(parents=True)
            (folder / "checkpoint").mkdir()
            (folder / "model/model.bin").write_bytes(b"int8")
            (folder / "checkpoint/model.safetensors").write_bytes(b"fp")
        model = path / "candidate/model/model.bin"
        fp = loop.digest(loop.PROFILE.seed / "checkpoint/model.safetensors")
        runs = [(path, dict(stage="accepted", model_sha=loop.digest(model),
                            parent_sha=fp, candidate_sha=loop.digest(model), checkpoint_sha=fp))]
        loop.verify_parent(runs)
        model.write_bytes(b"changed")
        with self.assertRaises(ValueError):
            loop.verify_parent(runs)

    def test_blind_scoring_and_gates(self):
        groups = ["fresh", "fixes", "anchors", "regression"]
        results = dict(before={g: [1, 2] for g in groups}, key=list(zip(groups, "ABAB")))
        votes = [("A", "B"), ("B", "A"), ("tie", "none"), ("B", "none")]
        stats = loop.tally(results, votes)
        state = dict(epoch=1, max_ms=100, broken=0)
        losses = [dict(general=1.54, dev=1.39)] * 2
        self.assertEqual(stats["fresh"]["repaired"], 1)
        self.assertEqual(stats["anchors"]["unchanged"], 1)
        self.assertFalse(loop.gates(stats, state, losses))
        self.assertTrue(loop.gates(stats, dict(state, max_ms=900), losses))
        self.assertTrue(loop.gates(stats, dict(state, broken=1), losses))
        self.assertTrue(loop.gates(stats, state, [losses[0], dict(general=1.61, dev=1.39)]))
        with self.profile("zh-CN"):
            seed = dict(general=2.1, dev=2.2)
            self.assertFalse(loop.gates(stats, state, [seed, seed], seed))
            self.assertTrue(loop.gates(stats, state, [seed, dict(general=2.15, dev=2.2)], seed))
            self.assertTrue(loop.gates(stats, state, [dict(general=2.2, dev=2.2)] * 2, seed))
        for i in range(4):
            bad = votes.copy()
            bad[i] = ("B", "A") if i % 2 == 0 else ("A", "B")
            self.assertTrue(loop.gates(loop.tally(results, bad), state, losses))
        with self.assertRaises(ValueError):
            loop.tally(results, [("A", "A")] + votes[1:])

    def test_promotion_requires_successful_pack_and_keeps_previous(self):
        self.path.joinpath("training.json").write_text(json.dumps({
            "losses": [dict(general=1.54, dev=1.39)] * 2}), "utf-8")
        loop.save(self.path / "results.json", {
            "before": {"fresh": [{}], "regression": [], "anchors": [], "fixes": [{"output": "old"}]},
            "after": {"fixes": [{"output": "new"}]}, "key": [["fresh", "B"], ["fixes", "A"]]})
        loop.write_rows(self.path / "blind.tsv", [(1, "fresh", "old", "new"), (2, "fix", "new", "old")])
        votes = self.path / "votes.tsv"
        loop.write_rows(votes, [(1, "B", "A"), (2, "A", "B")])
        state = dict(stage="judge", changed=2, epoch=1, broken=0, max_ms=100)
        with patch.object(loop, "package", side_effect=RuntimeError), self.assertRaises(RuntimeError):
            loop.decide(self.path, state, votes)
        self.assertEqual(loop.parent([(self.path, state)]), loop.PROFILE.seed)
        with patch.object(loop, "package", return_value="verified"):
            loop.decide(self.path, state, votes)
        history = [(self.path, state), (self.path / "later", {"stage": "rejected"})]
        self.assertEqual(loop.parent(history), self.path / "candidate")

    def test_prune_keeps_last_two_accepted_and_only_removes_matching_artifacts(self):
        runs = []
        for i, stage in enumerate(["accepted", "accepted", "accepted", "rejected", "rejected"]):
            folder = self.path / f"round-{i}"
            model = folder / "candidate/model/model.bin"
            model.parent.mkdir(parents=True)
            model.write_bytes(b"weights")
            runs.append((folder, dict(stage=stage, candidate_sha="changed" if i == 3 else loop.digest(model))))
        loop.prune(runs)
        self.assertEqual([(p / "candidate/model/model.bin").exists() for p, _ in runs],
                         [False, True, True, True, True])

    def test_prune_only_expires_verified_modal_updates_from_old_trials(self):
        runs = []
        for i in range(3):
            path = self.path / f"round-{i}"
            cache = path / "modal" / ("a" * 64)
            cache.mkdir(parents=True)
            updates = {}
            for epoch in ("2", "4"):
                update = cache / f"epoch-{epoch}.safetensors"
                update.write_bytes(b"update")
                updates[epoch] = loop.digest(update)
            log = cache / "training.json"
            loop.save(log, {"updates": updates})
            runs.append((path, dict(stage="rejected", inputs={"training.json": loop.digest(log)})))
            if i == 0:
                update.write_bytes(b"unrecognized")
            if i == 1:
                log.write_text("changed")
        loop.prune(runs)
        self.assertEqual([len(list(p.glob("modal/*/*.safetensors"))) for p, _ in runs], [1, 2, 2])


if __name__ == "__main__":
    unittest.main()
