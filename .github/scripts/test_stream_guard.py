import unittest
from stream_guard import evaluate

SHA = "a" * 40


class StreamGuardTests(unittest.TestCase):
    def check(self, author, paths, comments=(), sha=SHA):
        files = [p if isinstance(p, dict) else {"filename": p} for p in paths]
        return evaluate(author, sha, files, comments)[0]

    def test_a_accepts_own_paths(self):
        self.assertTrue(self.check("jamoliddinrikhsiyev", ["packages/netsim/src/a.ts", "apps/playground/src/a.ts"]))

    def test_a_cannot_touch_mobile_even_if_branch_is_named_b(self):
        self.assertFalse(self.check("jamoliddinrikhsiyev", ["apps/mobile/src/App.tsx"]))

    def test_b_accepts_mobile(self):
        self.assertTrue(self.check("Imation405", ["apps/mobile/src/App.tsx"]))

    def test_b_cannot_change_a(self):
        self.assertFalse(self.check("Imation405", ["services/api/app/main.py"]))

    def test_shared_and_unknown_paths_require_owner(self):
        for path in ["package.json", ".github/workflows/stream-boundaries.yml",
                     ".github/CODEOWNERS", "docs/SPLIT.md", "content/lessons/a.json", "new-folder/a"]:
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



if __name__ == "__main__":
    unittest.main()
