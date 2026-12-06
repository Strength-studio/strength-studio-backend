import copy
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from retention_review import review, ROOT, CATEGORIES


class RetentionDesignTests(unittest.TestCase):
    def setUp(self):
        self.matrix = json.loads((ROOT / 'docs/privacy/retention-matrix.proposed.json').read_text())
        self.inventory = json.loads((ROOT / 'docs/privacy/data-inventory.json').read_text())

    def test_all_classifications_are_pending_without_invented_retention_or_treatment(self):
        result = review(self.matrix, self.inventory)
        self.assertEqual(result['reason'], 'OWNER_POLICY_REQUIRED')
        self.assertEqual({item['category'] for item in result['categories']}, set(CATEGORIES))
        for rule in self.matrix['categories'].values():
            self.assertIsNone(rule['treatment'])
            self.assertTrue(all(value is None for value in rule['retention'].values()))
            self.assertIsNone(rule['exceptionRules'])
        self.assertFalse(result['executionEnabled'])
        self.assertFalse(result['automaticExpiryEnabled'])
        self.assertFalse(result['processorImplemented'])

    def test_proposed_durations_and_treatments_cannot_create_eligibility_or_enable_execution(self):
        # Synthetic proposal only. These numbers never enter the studio matrix.
        for rule in self.matrix['categories'].values():
            rule['treatment'] = 'ANONYMIZE'
            rule['retention'] = {'duration': 0, 'unit': 'DAYS', 'anchor': 'APPROVED_CLOSURE'}
        before = copy.deepcopy(self.matrix)
        result = review(self.matrix, self.inventory)
        self.assertEqual(self.matrix, before)
        self.assertEqual(result['status'], 'BLOCKED')
        self.assertFalse(result['accountAccessPerformed'])
        self.assertTrue(all('OWNER_APPROVAL' in item['pendingDecisions'] for item in result['categories']))
        self.assertNotIn('eligible', json.dumps(result).lower())

    def test_approval_labels_execution_switches_and_admin_overrides_fail_closed(self):
        proposals = []
        for changes in [{'status': 'APPROVED'}, {'executionEnabled': True}, {'execute': True}]:
            proposals.append({**self.matrix, **changes})
        for changes in [{'adminMayOverrideRetention': True}, {'approvalRecord': 'claimed-approval'},
                        {'approvalAuthority': 'ADMIN'}, {'auditEveryDecision': False},
                        {'exceptionsRequireAuthorityApproval': False}]:
            proposals.append({**self.matrix, 'governance': {**self.matrix['governance'], **changes}})
        for proposal in proposals:
            with self.subTest(proposal=proposal.keys()), self.assertRaises(ValueError):
                review(proposal, self.inventory)
        self.matrix['categories']['PROFILE']['status'] = 'APPROVED'
        with self.assertRaises(ValueError):
            review(self.matrix, self.inventory)

    def test_missing_entities_fields_categories_dependencies_and_copy_policies_are_rejected(self):
        inventory = copy.deepcopy(self.inventory)
        inventory['tables'][0]['categories'] = []
        with self.assertRaises(ValueError): review(self.matrix, inventory)
        inventory = copy.deepcopy(self.inventory)
        inventory['tables'][0]['fieldClasses'].pop('id')
        with self.assertRaises(ValueError): review(self.matrix, inventory)
        inventory = copy.deepcopy(self.inventory)
        inventory['tables'].append(inventory['tables'][0])
        with self.assertRaises(ValueError): review(self.matrix, inventory)
        inventory = copy.deepcopy(self.inventory)
        inventory['foreignKeys'][0]['target'] = 'missing.entity'
        with self.assertRaises(ValueError): review(self.matrix, inventory)
        inventory = copy.deepcopy(self.inventory)
        inventory['foreignKeys'][0]['deleteAction'] = 'c'
        with self.assertRaises(ValueError): review(self.matrix, inventory)
        inventory = copy.deepcopy(self.inventory)
        inventory['foreignKeys'][0]['columns'] = ['missing_field']
        with self.assertRaises(ValueError): review(self.matrix, inventory)
        del self.matrix['categories']['FINANCIAL']
        with self.assertRaises(ValueError): review(self.matrix, self.inventory)
        self.setUp()
        self.matrix['copies']['backups'] = 'automatically delete'
        with self.assertRaises(ValueError): review(self.matrix, self.inventory)

    def test_invalid_durations_and_anchors_do_not_become_implicit_defaults(self):
        for patch in [{'duration': True}, {'duration': -1}, {'duration': 1.5}, {'unit': 'HOURS'}, {'anchor': 'REQUEST_RECEIVED'}]:
            matrix = copy.deepcopy(self.matrix)
            matrix['categories']['PROFILE']['retention'].update(patch)
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                review(matrix, self.inventory)

    def test_cli_reads_metadata_only_has_no_execution_mode_and_redacts_invalid_input(self):
        script = ROOT / 'scripts/privacy/retention_review.py'
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'proposal.json'
            path.write_text(json.dumps(self.matrix))
            before = path.read_bytes()
            command = [sys.executable, str(script), '--matrix', str(path)]
            result = subprocess.run(command, capture_output=True, text=True, check=True)
            self.assertEqual(json.loads(result.stdout)['reason'], 'OWNER_POLICY_REQUIRED')
            self.assertEqual(path.read_bytes(), before)
            path.write_text('{synthetic-private-contact-value')
            result = subprocess.run(command, capture_output=True, text=True)
            self.assertEqual(result.returncode, 1)
            self.assertNotIn('synthetic-private', result.stdout + result.stderr)
            path.write_text('{"status":"PENDING_OWNER_APPROVAL","status":"APPROVED"}')
            result = subprocess.run(command, capture_output=True, text=True)
            self.assertEqual(result.returncode, 1)
            result = subprocess.run(command + ['--execute'], capture_output=True)
            self.assertNotEqual(result.returncode, 0)


if __name__ == '__main__':
    unittest.main()
