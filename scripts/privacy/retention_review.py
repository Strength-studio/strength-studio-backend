#!/usr/bin/env python3
"""Review a proposed retention matrix offline. No execution, DB, expiry or account access."""
import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CATEGORIES = (
    'PROFILE', 'AUTHENTICATION', 'FINANCIAL', 'SERVICE_HISTORY',
    'DISPUTE_EVIDENCE', 'AUDIT_SECURITY', 'NOTIFICATIONS_CONTACT',
)
PENDING = 'PENDING_OWNER_APPROVAL'
TREATMENTS = {'DELETE', 'ANONYMIZE', 'RETAIN', 'REVOKE', 'MINIMIZE'}
ANCHORS = {'APPROVED_CLOSURE', 'TRANSACTION_COMPLETED', 'SERVICE_COMPLETED',
           'DISPUTE_CLOSED', 'RECORD_CREATED', 'APPROVED_EXCEPTION_END'}
FIELD_CLASSES = {'DIRECT_IDENTIFIER', 'CREDENTIAL_OR_CAPABILITY',
                 'PRIVATE_EVIDENCE_BYTES', 'SENSITIVE_EXPORT_SNAPSHOT',
                 'STRUCTURED_DATA_REQUIRES_CONTENT_REVIEW',
                 'POTENTIAL_PERSONAL_FREE_TEXT', 'LINKABLE_IDENTIFIER',
                 'CONTEXT_LINKABLE_VIA_RECORD'}


def review(matrix, inventory):
    # Approval is deliberately not expressible in this planning format. A future
    # authorized processor needs a separate reviewed implementation and policy store.
    if set(matrix) != {'version', 'status', 'executionEnabled', 'governance', 'categories', 'copies'}:
        raise ValueError('Unsupported planning format')
    if matrix['version'] != 1 or matrix['status'] != PENDING or matrix['executionEnabled'] is not False:
        raise ValueError('Planning cannot approve a policy or enable execution')
    if matrix['governance'] != {
        'approvalAuthority': 'STUDIO_OWNER_OR_DESIGNATED_PRIVACY_AUTHORITY',
        'approvalRecord': None, 'adminMayOverrideRetention': False,
        'exceptionsRequireAuthorityApproval': True, 'auditEveryDecision': True,
    }:
        raise ValueError('Pending governance and independent authority are required')
    if set(matrix['categories']) != set(CATEGORIES):
        raise ValueError('Every proposed classification must be present exactly once')
    if set(matrix['copies']) != {'backups', 'exports_devices', 'providers', 'logs'}:
        raise ValueError('All secondary-copy decisions are required')
    if any(value is not None for value in matrix['copies'].values()):
        raise ValueError('Secondary-copy policies still require explicit owner approval')
    if inventory.get('classificationStatus') != PENDING:
        raise ValueError('Inventory classification is a proposal')
    tables = inventory['tables']
    names = [table['name'] for table in tables]
    if not names or len(names) != len(set(names)):
        raise ValueError('Inventory must contain uniquely named entities')
    for table in tables:
        if not table['categories'] or not set(table['categories']) <= set(CATEGORIES):
            raise ValueError('Unclassified entity')
        if set(table['fieldClasses']) != set(table['columns']):
            raise ValueError('Every field requires a sensitivity classification')
        if not set(table['fieldClasses'].values()) <= FIELD_CLASSES:
            raise ValueError('Unsupported field classification')
    by_name = {table['name']: table for table in tables}
    for edge in inventory['foreignKeys']:
        if edge['source'] not in names or edge['target'] not in names:
            raise ValueError('Unmapped dependency')
        if (not edge['columns'] or len(edge['columns']) != len(edge['targetColumns'])
                or not set(edge['columns']) <= set(by_name[edge['source']]['columns'])
                or not set(edge['targetColumns']) <= set(by_name[edge['target']]['columns'])
                or edge['deleteAction'] not in ('a', 'r')):
            raise ValueError('Unreviewed dependency or cascading delete')
    results = []
    for category in CATEGORIES:
        rule = matrix['categories'][category]
        if set(rule) != {'status', 'treatment', 'retention', 'exceptionRules'} or rule['status'] != PENDING:
            raise ValueError('Category remains pending owner approval')
        if rule['treatment'] is not None and rule['treatment'] not in TREATMENTS:
            raise ValueError('Unsupported proposed treatment')
        retention = rule['retention']
        if set(retention) != {'duration', 'unit', 'anchor'}:
            raise ValueError('Explicit retention dimensions are required')
        duration = retention['duration']
        if duration is not None and (type(duration) is not int or duration < 0):
            raise ValueError('Proposed duration must be a nonnegative integer')
        if retention['unit'] not in (None, 'DAYS', 'MONTHS', 'YEARS') or retention['anchor'] not in (None, *ANCHORS):
            raise ValueError('Unsupported proposed retention unit or anchor')
        if rule['exceptionRules'] is not None:
            raise ValueError('Exception and hold rules require authority approval')
        pending = ['OWNER_APPROVAL', 'EXCEPTION_AND_HOLD_RULES', 'FIELD_LEVEL_TREATMENT_REVIEW']
        if rule['treatment'] is None:
            pending.append('TREATMENT')
        for dimension, value in retention.items():
            if value is None:
                pending.append('RETENTION_' + dimension.upper())
        # Report identifiers/counts only; never echo arbitrary proposal values.
        results.append({'category': category, 'status': PENDING,
                        'entityCount': sum(category in table['categories'] for table in tables),
                        'pendingDecisions': pending})
    return {'status': 'BLOCKED', 'reason': 'OWNER_POLICY_REQUIRED',
            'mode': 'DESIGN_REVIEW_ONLY', 'executionEnabled': False,
            'automaticExpiryEnabled': False, 'accountAccessPerformed': False,
            'entityCount': len(tables), 'dependencyCount': len(inventory['foreignKeys']),
            'categories': results, 'secondaryCopyPolicy': PENDING,
            'processorImplemented': False}


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError('Duplicate proposal key')
        result[key] = value
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--matrix', type=Path, default=ROOT / 'docs/privacy/retention-matrix.proposed.json')
    args = parser.parse_args()
    try:
        matrix = json.loads(args.matrix.read_text(), object_pairs_hook=unique_object)
        inventory = json.loads((ROOT / 'docs/privacy/data-inventory.json').read_text())
        print(json.dumps(review(matrix, inventory), indent=2))
        return 0  # A valid blocked design review, never an execution/go-live signal.
    except (OSError, ValueError, TypeError, KeyError):
        print(json.dumps({'status': 'BLOCKED', 'reason': 'INVALID_PROPOSAL', 'executionEnabled': False}))
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
