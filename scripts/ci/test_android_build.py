import subprocess
import unittest
from unittest.mock import Mock
from android_build import build


class AndroidBuildRetryTests(unittest.TestCase):
    def test_success_needs_one_real_successful_result(self):
        run = Mock(return_value=subprocess.CompletedProcess(['build'], 0, 'Built artifact\n'))
        sleep = Mock()
        self.assertEqual(build(['build'], run=run, sleep=sleep), 0)
        self.assertEqual(run.call_count, 1)
        sleep.assert_not_called()

    def test_compiler_failure_is_not_retried(self):
        run = Mock(return_value=subprocess.CompletedProcess(['build'], 1, 'Compilation failed\n'))
        sleep = Mock()
        self.assertEqual(build(['build'], run=run, sleep=sleep), 1)
        self.assertEqual(run.call_count, 1)
        sleep.assert_not_called()

    def test_limited_download_retries_identical_command_then_requires_success(self):
        limited = ('Received status code 429 from server: Too Many Requests\n'
                   'Gradle threw an error while downloading artifacts from the network.\n')
        run = Mock(side_effect=[subprocess.CompletedProcess(['build'], 1, limited),
                                subprocess.CompletedProcess(['build'], 0, 'Built artifact\n')])
        sleep = Mock()
        self.assertEqual(build(['build', '--release'], run=run, sleep=sleep), 0)
        self.assertEqual(run.call_args_list[0], run.call_args_list[1])
        sleep.assert_called_once_with(30)

    def test_exhausted_download_failure_remains_a_failure(self):
        limited = ('Received status code 429\n'
                   'Gradle threw an error while downloading artifacts from the network.\n')
        run = Mock(return_value=subprocess.CompletedProcess(['build'], 9, limited))
        sleep = Mock()
        self.assertEqual(build(['build'], run=run, sleep=sleep), 9)
        self.assertEqual(run.call_count, 3)
        self.assertEqual([c.args[0] for c in sleep.call_args_list], [30, 60])


if __name__ == '__main__':
    unittest.main()
