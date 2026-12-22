"""Fast tests for the unattended workflow, with no GPU or model required."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import continual as loop


class RoundTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name)
        local = patch.multiple(loop, HOME=self.path, START=self.path / "seed")
        local.start()
        self.addCleanup(local.stop)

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
            loop.fit(self.path, {}, loop.START, [], votes)
            train.assert_not_called()
        self.assertEqual(loop.read(self.path / "state.json")["stage"], "skipped")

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
        for folder in (loop.START, path / "candidate"):
            (folder / "model").mkdir(parents=True)
            (folder / "checkpoint").mkdir()
            (folder / "model/model.bin").write_bytes(b"int8")
            (folder / "checkpoint/model.safetensors").write_bytes(b"fp")
        model = path / "candidate/model/model.bin"
        fp = loop.digest(loop.START / "checkpoint/model.safetensors")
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
        self.assertEqual(loop.parent([(self.path, state)]), loop.START)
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


if __name__ == "__main__":
    unittest.main()
