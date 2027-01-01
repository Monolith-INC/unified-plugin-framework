import importlib.util
import hashlib
import shlex
import json
import os
import pathlib
import shutil
import tempfile
import unittest

path = pathlib.Path(__file__).resolve().parents[1] / 'scripts/check-live-delivery.py'
spec = importlib.util.spec_from_file_location('harness', path)
harness = importlib.util.module_from_spec(spec)
spec.loader.exec_module(harness)

class ABTRecoveryQualificationTest(unittest.TestCase):
    def test_captured_blocker_and_negative_results(self):
        prior = pathlib.Path(os.environ.get('UPF_TEST_ABT_RECOVERY_EVIDENCE', '/nonexistent-abt-recovery-evidence'))
        if not prior.is_dir(): self.skipTest('Exact captured evidence not present')
        result = json.loads((prior/'result.json').read_text())
        project = pathlib.Path(result['project'])
        proof = harness.verify_abt_blocker(prior, result, project)
        self.assertEqual(len(proof['artifact_sha256']), 16)
        self.assertEqual(len(proof['plans']), 2)
        for changed in ({'status':'passed'}, {'failure':'No failure'}, {'entry':'chat'}):
            with self.subTest(changed=changed), self.assertRaises(harness.QualificationFailure):
                harness.verify_abt_blocker(prior, {**result, **changed}, project)

    def test_native_repair_readback_requires_exact_four_changes(self):
        import zipfile
        prior = pathlib.Path(os.environ.get('UPF_TEST_ABT_RECOVERY_EVIDENCE', '/nonexistent-abt-recovery-evidence'))
        if not prior.is_dir(): self.skipTest('Exact captured evidence not present')
        result = json.loads((prior/'result.json').read_text())
        source_project = pathlib.Path(result['project'])
        reviewed = harness.verify_abt_blocker(prior, result, source_project)
        with tempfile.TemporaryDirectory() as d:
            project = pathlib.Path(d)
            artifacts = project/'.upf-tools/staging/agile'; artifacts.mkdir(parents=True)
            source = project/reviewed['source']['path']; source.parent.mkdir(parents=True)
            shutil.copyfile(source_project/reviewed['source']['path'], source)
            with zipfile.ZipFile(prior/'abt-dev17-recovery-regression-evidence.zip') as archive:
                proof = json.loads(archive.read('evidence.json'))
                for name in reviewed['artifact_sha256']:
                    target = artifacts/name; target.parent.mkdir(parents=True,exist_ok=True)
                    original=archive.read(name)
                    if name.startswith('Implementation_Plans/'):
                        original=original.replace(b'Task decomposition will add Staging, Review, and Breakdown after the delivery Tasks. No Task selection is recorded in this draft plan.', b'The approved Task selection is recorded in task_refs, task_roles and excluded_task_roles above.')
                    elif name in reviewed['breakdowns']:
                        original=original.replace(b'- [ ] Confirm the selected Tasks and their relationship to the Story and plan are recorded.', b'- [x] Confirm the selected Tasks and their relationship to the Story and plan are recorded.',1)
                    target.write_bytes(original)
            terminal={**proof['terminal_result'],'run_id':'new-native-run'}
            event={'arguments':{'source':reviewed['source']['path'],'source_kind':'path','destination':'local','language':'en'},
                   'result':{'content':[{'type':'text','text':json.dumps(terminal)}]}}
            recovery={'prior':str(prior),'review':reviewed}
            receipt=harness.verify_repaired_abt(project,recovery,event)
            self.assertEqual(len(receipt['changed_artifacts']),4)
            self.assertEqual(receipt['preserved_artifacts'],12)
            target=artifacts/reviewed['breakdowns'][0]
            target.write_bytes(target.read_bytes().replace(b'- [ ] Confirm the selected Tasks',b'- [x] Confirm the selected Tasks'))
            with self.assertRaises(harness.QualificationFailure):
                harness.verify_repaired_abt(project,recovery,event)

    def test_exact_installer_receipt_and_installed_source_readback(self):
        # Disposable synthetic verifier fixture only; never alters captured run.
        with tempfile.TemporaryDirectory() as d:
            project = pathlib.Path(d)
            version, prior_version, owner_version = '0.15.5-dev.18','0.15.5-dev.17','0.16.3'
            dist = project/'.upf-tools/distributions'/version
            dependency = dist/'dependencies'/f'agile-backlog-toolkit@{owner_version}'
            dependency.mkdir(parents=True)
            (dependency/'VERSION').write_text(owner_version+'\n')
            (dependency/'orchestrator_core').mkdir()
            for name in ('native_refinement.py','refinement.py'):
                (dependency/'orchestrator_core'/name).write_text('# synthetic owner runtime\n')
            installed=project/'.upf-tools/plugins/agile-backlog-toolkit'
            shutil.copytree(dependency,installed/'source')
            (installed/'upf-source.json').write_text(json.dumps({'source':str(dependency),'version':owner_version}))
            log=project/'install.log'
            receipt={'ok':True,'exitCode':0,'project':str(project),'distribution':str(dist),'followUps':[],
              'result':{'value':{'pluginChecks':[{'host':'codex','plugins':[{'plugin':'agile-backlog-toolkit','installed':'verified','configured':'verified'}]}]}}}
            log.write_text(json.dumps(receipt)+'\n')
            self.assertEqual(harness.verify_abt_owner_upgrade(log,project,version,owner_version,prior_version)['owner_version'],owner_version)
            with self.assertRaises(harness.QualificationFailure):
                harness.verify_abt_owner_upgrade(log,project,version,'0.16.2',prior_version)
            (installed/'source/orchestrator_core/refinement.py').write_text('# changed runtime\n')
            with self.assertRaises(harness.QualificationFailure):
                harness.verify_abt_owner_upgrade(log,project,version,owner_version,prior_version)
            shutil.copyfile(dependency/'orchestrator_core/refinement.py',installed/'source/orchestrator_core/refinement.py')
            log.write_text(json.dumps({**receipt,'followUps':['knowledge-content']})+'\n')
            with self.assertRaises(harness.QualificationFailure):
                harness.verify_abt_owner_upgrade(log,project,version,owner_version,prior_version)

    def test_retained_orientation_requires_owner_receipt_and_equivalent_bytes(self):
        with tempfile.TemporaryDirectory() as d:
            project = pathlib.Path(d).resolve()
            old, new = '0.15.5-dev.17', '0.15.5-dev.18'
            base = project / '.upf-tools/distributions'
            files = ['packages/cli/scripts/codex-orientation.py', 'skills/using-upf/SKILL.md', 'packages/cli/dist/index.js']
            for version in (old,new):
                for path in files:
                    f = base/version/path
                    f.parent.mkdir(parents=True,exist_ok=True)
                    f.write_text('exact retained source '+path)
            registry=project/'.codex/hooks.json'
            registry.parent.mkdir()
            handler={'type':'command','command':shlex.join(['python3','-I',str(base/old/files[0]),str(project)])}
            groups={event:[{'matcher': matcher, 'hooks':[handler]}] for event,matcher in
                    [('SessionStart','startup|resume'),('UserPromptSubmit','')]}
            registry.write_text(json.dumps({'hooks':groups}))
            entries=[]
            for event, group in groups.items():
                encoded=json.dumps({'matcher':group[0]['matcher'],'handler':handler},sort_keys=True,indent=2,ensure_ascii=False)+'\n'
                entries.append({'event':event,'groupIndex':0,'handlerIndex':0,'definitionDigest':hashlib.sha256(encoded.encode()).hexdigest()})
            receipt= {'schema':1,'writer':'upf-orientation-v1','project':str(project),'host':'codex','registry':str(registry),'format':'json','afterDigest':hashlib.sha256(registry.read_bytes()).hexdigest(),'entries':entries}
            proof=project/'.upf-tools/orientation-receipt-codex.json'
            proof.write_text(json.dumps(receipt))
            self.assertEqual(harness.verify_retained_orientation(project,new,old)['script'],str(base/old/files[0]))
            with self.assertRaises(harness.QualificationFailure):
                harness.verify_retained_orientation(project,new,new)
            (base/old/files[0]).write_text('different source')
            with self.assertRaises(harness.QualificationFailure):
                harness.verify_retained_orientation(project,new,old)

if __name__=='__main__': unittest.main()
