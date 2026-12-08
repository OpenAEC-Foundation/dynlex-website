"""Both repositories can finish checks out of order while another release holds the host lock."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]


class WebsiteUpdate(unittest.TestCase):
    def test_outdated_either_revision_skips_publication_after_taking_shared_lock(self):
        for outdated in ('dynlex', 'dynlex-website'):
            with self.subTest(outdated=outdated), tempfile.TemporaryDirectory() as directory:
                root = Path(directory) / 'dynlex.com'
                stage = root / '.deploy/run.test'
                (stage / 'site').mkdir(parents=True)
                root.joinpath('current').symlink_to('releases/production')
                fields = {}

                # Use real git transport against local master refs. Start with both
                # refs current, then advance one while the publisher is waiting.
                env = dict(os.environ, GIT_CONFIG_GLOBAL=str(Path(directory) / 'gitconfig'))
                def git(*args, cwd=directory):
                    return subprocess.check_output(['git', *args], cwd=cwd, env=env, stdin=subprocess.DEVNULL, text=True).strip()

                for repo in ('dynlex', 'dynlex-website'):
                    bare = Path(directory) / repo
                    git('init', '--quiet', '--bare', '--initial-branch=master', str(bare))
                    git('config', '--global', f'url.{bare}.insteadOf',
                        f'https://github.com/OpenAEC-Foundation/{repo}.git')
                    tree = git('mktree', cwd=bare)
                    commit = git('-c', 'user.name=Test', '-c', 'user.email=test@example.com',
                                 'commit-tree', tree, '-m', 'Initial revision', cwd=bare)
                    git('update-ref', 'refs/heads/master', commit, cwd=bare)
                    key = 'compilerRevision' if repo == 'dynlex' else 'websiteRevision'
                    fields[key] = commit
                manifest = json.dumps(fields).encode()
                (stage / 'site/release.json').write_bytes(manifest)
                release = hashlib.sha256(manifest).hexdigest()
                with (root / '.deploy/publish.lock').open('w') as lock:
                    fcntl.flock(lock, fcntl.LOCK_EX)
                    with subprocess.Popen(['bash', str(ROOT/'scripts/publish_release.sh'),
                                           str(root), str(stage), release, 'false'],
                                          env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True) as process:
                        try:
                            with self.assertRaises(subprocess.TimeoutExpired):
                                process.wait(timeout=0.15)
                            bare = Path(directory) / outdated
                            commit = git('-c', 'user.name=Test', '-c', 'user.email=test@example.com',
                                         'commit-tree', tree, '-p', 'master', '-m', 'Next revision', cwd=bare)
                            git('update-ref', 'refs/heads/master', commit, cwd=bare)
                        finally:
                            fcntl.flock(lock, fcntl.LOCK_UN)
                        out, err = process.communicate(timeout=10)
                        self.assertEqual(process.returncode, 0, err)
                        self.assertIn('superseded', out)
                self.assertEqual(os.readlink(root/'current'), 'releases/production')
                self.assertFalse((root/'releases'/release).exists())


if __name__ == '__main__':
    unittest.main()
