"""Run an unchanged Android build, retrying only explicit artifact HTTP429 failures."""
import subprocess
import sys
import time


def build(command, *, run=subprocess.run, sleep=time.sleep, attempts=3):
    if not command or attempts < 1 or attempts > 3:
        raise ValueError('A build command and one to three attempts are required')
    for attempt in range(attempts):
        result = run(command, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        output = result.stdout or ''
        print(output, end='' if output.endswith('\n') else '\n', flush=True)
        if result.returncode == 0:
            return 0
        limited = (
            'Received status code 429' in output
            and 'Gradle threw an error while downloading artifacts from the network' in output
        )
        if not limited or attempt + 1 == attempts:
            return result.returncode
        delay = 30 * (attempt + 1)
        print(f'Artifact repository returned HTTP429; retrying unchanged build in {delay}s '
              f'(attempt {attempt + 2}/{attempts}).', flush=True)
        sleep(delay)
    raise AssertionError('unreachable')


if __name__ == '__main__':
    args = sys.argv[1:]
    if args[:1] == ['--']:
        args = args[1:]
    if not args:
        print('Usage: android_build.py -- flutter build apk ...', file=sys.stderr)
        sys.exit(2)
    sys.exit(build(args))
