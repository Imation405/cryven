import unittest
from unittest.mock import patch
from stream_guard import evaluate, event_pr_numbers

SHA = "a" * 40


class StreamGuardTests(unittest.TestCase):
    def check(self, author, paths, comments=(), sha=SHA):
        files = [p if isinstance(p, dict) else {"filename": p} for p in paths]
        return evaluate(author, sha, files, comments)[0]

    def test_a_accepts_own_paths(self):
        self.assertTrue(self.check("jamoliddinrikhsiyev", ["packages/netsim/src/a.ts", "apps/playground/src/a.ts"]))

    def test_a_cannot_touch_mobile_even_if_branch_is_named_b(self):
        self.assertFalse(self.check("jamoliddinrikhsiyev", ["apps/mobile/src/App.tsx"]))

    def test_learning_content_belongs_to_a(self):
        for path in ["content/lessons/a.json", "content/questions/a.json", "content/cards/a.json",
                     "content/tracks/a.json", "content/i18n/ru/les/a.md", "content/glossary.json"]:
            with self.subTest(path=path):
                self.assertTrue(self.check("jamoliddinrikhsiyev", [path]))
                self.assertFalse(self.check("Imation405", [path]))
        self.assertFalse(self.check("jamoliddinrikhsiyev", ["content/cards/a.json", "package.json"]))
        self.assertFalse(self.check("jamoliddinrikhsiyev", ["apps/mobile/src/i18n/ru.json"]))

    def test_b_accepts_mobile(self):
        self.assertTrue(self.check("Imation405", ["apps/mobile/src/App.tsx"]))

    def test_b_cannot_change_a(self):
        self.assertFalse(self.check("Imation405", ["services/api/app/main.py"]))

    def test_shared_and_unknown_paths_require_owner(self):
        for path in ["package.json", ".github/workflows/stream-boundaries.yml",
                     ".github/CODEOWNERS", "docs/SPLIT.md", "content/README.md", "content/media/a.png",
                     "content/lessons-old/a", "content/glossary.json.bak", "package-lock.json",
                     "docs/TASKS.md", "new-folder/a"]:
            self.assertFalse(self.check("jamoliddinrikhsiyev", [path]))
            self.assertFalse(self.check("Imation405", [path]))

    def test_path_prefix_must_include_slash(self):
        self.assertFalse(self.check("Imation405", ["apps/mobile-evil/a"]))

    def test_unknown_author_requires_owner(self):
        self.assertFalse(self.check("someone", ["apps/mobile/a"]))

    def test_rename_checks_both_paths_and_deletion(self):
        self.assertFalse(self.check("jamoliddinrikhsiyev", [{"filename": "packages/a", "previous_filename": "apps/mobile/a"}]))
        self.assertFalse(self.check("jamoliddinrikhsiyev", [{"filename": "apps/mobile/a", "status": "removed"}]))

    def test_only_exact_owner_command_for_exact_sha(self):
        def comment(login, body):
            return {"user": {"login": login}, "body": body}
        command = "/cryven-allow-cross-stream " + SHA
        self.assertTrue(self.check("jamoliddinrikhsiyev", ["apps/mobile/a"], [comment("Imation405", command)]))
        for c in [comment("jamoliddinrikhsiyev", command), comment("someone", command),
                  comment("Imation405", command + " extra"),
                  comment("Imation405", "/cryven-allow-cross-stream " + "b" * 40)]:
            self.assertFalse(self.check("jamoliddinrikhsiyev", ["apps/mobile/a"], [c]))

    def test_new_commit_invalidates_exception(self):
        c = {"user": {"login": "Imation405"}, "body": "/cryven-allow-cross-stream " + SHA}
        self.assertFalse(self.check("jamoliddinrikhsiyev", ["apps/mobile/a"], [c], sha="b" * 40))

    def test_issue_comment_routes_only_pull_requests(self):
        self.assertEqual(event_pr_numbers({"issue": {"number": 6}}, "/repos/x"), [])
        self.assertEqual(event_pr_numbers({"issue": {"number": 6, "pull_request": {}}}, "/repos/x"), [6])

    def test_workflow_signal_routes_pr_numbers_without_executing_payload(self):
        run = {"event": "pull_request", "head_sha": SHA, "pull_requests": [{"number": 6}]}
        self.assertEqual(event_pr_numbers({"workflow_run": run}, "/repos/x"), [6])
        self.assertEqual(event_pr_numbers({"workflow_run": {**run, "event": "push"}}, "/repos/x"), [])

    def test_fork_signal_falls_back_to_associated_prs(self):
        run = {"event": "pull_request", "head_sha": SHA, "pull_requests": []}
        with patch("stream_guard.pages", return_value=[{"number": 6}]) as fetch:
            self.assertEqual(event_pr_numbers({"workflow_run": run}, "/repos/x"), [6])
            fetch.assert_called_once_with("/repos/x/commits/" + SHA + "/pulls")

    def test_signal_rejects_malformed_sha(self):
        with self.assertRaises(RuntimeError):
            event_pr_numbers({"workflow_run": {"event": "pull_request", "head_sha": "bad/path"}}, "/repos/x")



if __name__ == "__main__":
    unittest.main()
