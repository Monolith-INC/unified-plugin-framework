import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { nextDiscovery } from '@agent-plugins/workflows';
import { requiredDiscoveryChecks, DISCOVERY_OPERATIONS } from '../../workflows/dist/discovery.js';
import { discoveryTestProject } from './discovery-test-project.mjs';
import { openDiscovery, readLocalApproval, readSavedDiscovery, recordRequirements, resumePreviewHandoff, savedDesign, saveDiscovery } from '../dist/question-session.js';
import { discoveryState, draftTreeRequest } from '../dist/question-command.js';

for (const mode of DISCOVERY_OPERATIONS) test(mode+' converges on requirements before Agile', t => {
  const {root}=discoveryTestProject(t,'planning-input-');
  const session='test-'+mode;
  writeFileSync(join(root,'design.md'),'# Approved design\nShow task counts.');
  const design=savedDesign(root,'design.md');
  const steps=requiredDiscoveryChecks(mode).flatMap(group=>group[0].includes('+')
    ? group[0].slice('bmad-review:'.length).split('+').map(lens=>'bmad-review:'+lens)
    : [group[0]]);
  writeFileSync(join(root,'.memlog.md'),'---\nstatus: complete\n---\n- Native forge fixture result.\n');
  writeFileSync(join(root,'forge-report.html'),'<html><body>Forge fixture</body></html>');
  const results=steps.map(step=>({step,status:'completed',evidence:'Native test-boundary result',
    ...(step==='bmad-forge-idea'?{sessionRecord:'.memlog.md'}:{}),
    ...(step.startsWith('bmad-review:')||['bmad-prd','bmad-product-brief'].includes(step)?{revision:design.revision,material:design.material}:{})}));
  // Exercise the real review transition with valid simulated native outputs.
  // Comprehensive deliberately chooses the product brief, not the PRD.
  const review={phase:'active',node:'review',session,occurrence:10,project:root,
    ...design,work:{mode,selected:[],results}};
  const shown=nextDiscovery(review,{kind:'ask',capabilities:{native:null,canvas:null,reply:true}});
  assert.ok(shown.state.pending);
  const approved=nextDiscovery(shown.state,{kind:'answer',revision:design.revision,
    response:{channel:'text',instance:shown.state.pending.instance,value:'I approve this design'}});
  assert.equal(approved.state.node,'complete');
  const opened=openDiscovery(root,discoveryState,session,{phase:'active',node:'context',session,occurrence:0});
  assert.equal(saveDiscovery(opened,{state:approved.state,design},discoveryState),undefined);
  const stored=readSavedDiscovery(root,session,discoveryState);
  const approval=readLocalApproval(root,stored.record);
  assert.ok(approval);
  const handoff=resumePreviewHandoff(root,approval,stored.record).handoff;
  assert.equal(handoff.nextAction.plugin,'bmad-method');
  assert.equal(handoff.nextAction.skill,'bmad-prd');
  const tree={session,instance:approval.approval.instance,revision:design.revision,
    items:[{ref:'draft:story',kind:'story',title:'Show counts',parent:null}]};
  assert.equal(draftTreeRequest(root,tree).kind,'recovery');
  writeFileSync(join(root,'requirements.md'),'# Requirements\nFR-1: Show counts.');
  const req=savedDesign(root,'requirements.md');
  const returned=recordRequirements(root,stored,req.designPath,req.revision,discoveryState);
  assert.equal(returned.handoff.nextAction.plugin,'agile-backlog-toolkit');
  assert.equal(draftTreeRequest(root,tree).kind,'draft-tree-checked');
  const resumed=readSavedDiscovery(root,session,discoveryState);
  assert.deepEqual(resumePreviewHandoff(root,approval,resumed.record),{handoff:returned.handoff});
  writeFileSync(join(root,'requirements.md'),'# Changed');
  assert.equal(draftTreeRequest(root,tree).kind,'recovery');
});
