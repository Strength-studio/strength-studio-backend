#!/usr/bin/env python3
"""Deliver real SIGINT in the CREATE acknowledgement window of a real restore."""
import json
import os
import signal
import sys
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'infra/backup'))
import studio_backup

real_run = studio_backup.run


def interrupt_after_create(args, env, **kwargs):
    result = real_run(args, env, **kwargs)
    if any(arg.startswith('CREATE DATABASE ') for arg in args):
        os.kill(os.getpid(), signal.SIGINT)
    return result


if __name__ == '__main__':
    interrupted = False
    with patch('studio_backup.run', side_effect=interrupt_after_create):
        try:
            studio_backup.restore(sys.argv[1], target_db=sys.argv[2], keep_target=True, post_restore_sanitize=True)
        except KeyboardInterrupt:
            interrupted = True
    if not interrupted:
        raise AssertionError('Restore did not replay the real SIGINT')
    print(json.dumps({'interrupted': True}))
