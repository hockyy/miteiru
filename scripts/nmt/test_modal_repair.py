"""Exercise the cloud handoff with a tiny CPU model. No credentials, network or GPU."""
import hashlib
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import torch
from safetensors.torch import save_file

import repair


class ModalRepairTest(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        root = Path(work.name)
        self.args = SimpleNamespace(round_data=root, out=root, checkpoint=root / "base", teacher=root / "seed")
        (root / "fresh.tsv").write_text("never upload this\n", "utf-8")
        self.profile = repair.PROFILES["zh-CN"]
        self.log = dict(lang=self.profile.lang, sha256={"model.safetensors": "parent"}, teacher_sha256="seed")
        self.saved = {}
        self.model = torch.nn.Linear(2, 1, bias=False)
        self.model.register_parameter("frozen", torch.nn.Parameter(torch.ones(1), requires_grad=False))

    def fake_job(self, cmd, check, env):
        self.assertTrue(check)
        self.assertEqual(env["PYTHONDONTWRITEBYTECODE"], "1")
        self.assertEqual(cmd[1], "run")
        request = json.loads(Path(cmd[cmd.index("--request") + 1]).read_bytes())
        self.assertEqual(set(request), {"general", "dev", "focus", "pool", "log"})
        self.assertNotIn("never upload", json.dumps(request))
        result = Path(cmd[cmd.index("--output") + 1])
        result.mkdir()
        updates = {}
        for epoch in (2, 4):
            path = result / f"epoch-{epoch}.safetensors"
            save_file({"weight": torch.full((1, 2), float(epoch))}, path)
            updates[str(epoch)] = hashlib.sha256(path.read_bytes()).hexdigest()
        seed_loss = dict(general=1.2, dev=1.3)
        report = dict(request["log"], provider="modal", seed_loss=seed_loss,
                      losses=[dict(seed_loss, epoch=i) for i in range(5)], updates=updates)
        (result / "training.json").write_text(json.dumps(report), "utf-8")

    def fit(self, cli="modal"):
        def save(epoch, model):
            self.saved[epoch] = model.weight.detach().tolist()

        with patch.object(repair.shutil, "which", return_value=cli), \
                patch.object(repair, "trainable_model", return_value=self.model):
            repair.cloud_fit(self.args, self.profile, None, [], [], [("Hello", "你好")], [], self.log, save)

    def test_resumes_downloaded_updates_without_a_second_job(self):
        with patch.object(repair.subprocess, "run", side_effect=self.fake_job) as train:
            self.fit()
            self.fit(cli=None)
            train.assert_called_once()
        self.assertEqual(self.saved, {2: [[2., 2.]], 4: [[4., 4.]]})
        self.assertEqual(self.model.frozen.item(), 1.)

    def test_missing_cli_cannot_fall_back_to_training_locally(self):
        with patch.object(repair.subprocess, "run") as train, self.assertRaisesRegex(RuntimeError, "Modal CLI"):
            self.fit(cli=None)
        train.assert_not_called()

    def test_changed_metadata_or_invalid_scores_stop_before_export(self):
        with patch.object(repair.subprocess, "run", side_effect=self.fake_job) as train:
            self.fit()
            self.saved.clear()
            log = next(self.args.round_data.glob("modal/*/training.json"))
            report = json.loads(log.read_bytes())
            for changes in [dict(lang="ja"), dict(teacher_sha256="wrong"), dict(losses=[]),
                            dict(seed_loss=dict(general=float("nan"), dev=1.2))]:
                log.write_text(json.dumps(dict(report, **changes)), "utf-8")
                with self.assertRaises(ValueError):
                    self.fit()
            train.assert_called_once()
            self.assertFalse(self.saved)

    def test_wrong_digest_cannot_be_exported_or_trigger_a_paid_retry(self):
        with patch.object(repair.subprocess, "run", side_effect=self.fake_job) as train:
            self.fit()
            self.saved.clear()
            file = next(self.args.round_data.glob("modal/*/epoch-2.safetensors"))
            file.write_bytes(b"corrupt")
            with self.assertRaisesRegex(ValueError, "hash mismatch"):
                self.fit()
            train.assert_called_once()
            self.assertFalse(self.saved)

    def test_rejects_unexpected_weights_and_non_finite_values(self):
        for values in [{"frozen": torch.ones(1)}, {"weight": torch.ones(2)},
                       {"weight": torch.full((1, 2), float("nan"))}]:
            with patch.object(repair.subprocess, "run", side_effect=self.fake_job), \
                    patch("safetensors.torch.load_file", return_value=values):
                with self.assertRaises(ValueError):
                    self.fit()
                self.assertFalse(self.saved)


if __name__ == "__main__":
    unittest.main()
