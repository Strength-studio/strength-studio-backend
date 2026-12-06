#!/usr/bin/env python3
"""Gate 2 live regression: commit a user after pg_dump's snapshot, before metrics.

Uses real PostgreSQL client processes and the real backup implementation. The hook
only schedules a deterministic concurrent write; it does not replace database IO.
"""
import json
import subprocess
import sys
import uuid
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'infra/backup'))
import studio_backup

real_popen = subprocess.Popen
concurrent_user = str(uuid.uuid4())


class DumpWithConcurrentCommit:
    def __init__(self, process, env):
        self.process = process
        self.env = env
        self.committed = False

    def __getattr__(self, name):
        return getattr(self.process, name)

    def wait(self, *args, **kwargs):
        code = self.process.wait(*args, **kwargs)
        if code == 0 and not self.committed:
            studio_backup.run(
                ['psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-c',
                 "INSERT INTO public.app_user (id, normalized_email, role, account_state) "
                 f"VALUES ('{concurrent_user}'::uuid, '{concurrent_user}@staging.local', 'CLIENT', 'INVITED')"],
                self.env, stdout=subprocess.DEVNULL,
            )
            self.committed = True
        return code


def intercept_dump(args, **kwargs):
    process = real_popen(args, **kwargs)
    return DumpWithConcurrentCommit(process, kwargs['env']) if args[0] == 'pg_dump' else process


if __name__ == '__main__':
    with patch('studio_backup.subprocess.Popen', side_effect=intercept_dump):
        result = studio_backup.backup(sys.argv[1])
    result['concurrentUserId'] = concurrent_user
    print(json.dumps(result))
