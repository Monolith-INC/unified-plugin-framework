#!/usr/bin/env python3
"""Deterministic qualification controls derived from the dev.18 actual native trace."""
import copy
import importlib.util
import json
from pathlib import Path
import unittest

RUNNER = Path(__file__).resolve().parents[1] / 'scripts/check-live-delivery.py'
spec=importlib.util.spec_from_file_location('harness',RUNNER); harness=importlib.util.module_from_spec(spec);spec.loader.exec_module(harness)
SESSION='native-owner-selection-fixture'
STORIES=['STORY-0002','STORY-0008']
OWNER_INSTRUCTION='Choose the existing published Story to plan; then call upf_discovery_entry with the same project and session, operation next and the top-level story field set to that exact canonical Story ID. Do not send an event, redraft or republish the backlog.'
MODEL_RATIONALE='Publication is verified. I’ll proceed with the date-management Story first because the overdue Story depends on it.'

def native_call(arguments, result, status='completed'):
    return {'type':'mcpToolCall','server':'upf_discovery','tool':'upf_discovery_entry','status':status,'arguments':arguments,'result':{'content':[{'type':'text','text':json.dumps(result)}]}}

OFFER=native_call({'operation':'next','session':SESSION}, {'kind':'ready','state':{'session':SESSION},'workflow':{
    'step':'implementation-planning','next':'select-story','owner':'codex-workflows-plugin',
    'stories':[{'id':STORIES[0],'ref':'.upf-tools/staging/agile/Tickets/Ready/story-manage-task-due-dates.md','kind':'user_story','parent':'FEATURE-0001'},
               {'id':STORIES[1],'ref':'.upf-tools/staging/agile/Tickets/Ready/story-find-overdue-tasks.md','kind':'user_story','parent':'FEATURE-0001'}],
    'publication':{'items':[{'id':i,'kind':'user_story'} for i in STORIES]},
    'storySelection':[{'id':i,'request':{'operation':'next','story':i}} for i in STORIES], 'instruction':OWNER_INSTRUCTION}})
SELECT=native_call({'operation':'next','session':SESSION,'story':STORIES[0]}, {'kind':'ready','state':{'session':SESSION},'workflow':{'id':STORIES[0],'next':'prepare-scoped-requirements','owner':'codex-workflows-plugin'}})
EXPECTED={'story':STORIES[0],'session':SESSION}

def changed(item, args=None, result=None, status=None):
    i=copy.deepcopy(item)
    if args: i['arguments'].update(args)
    if result:
        d=harness.unwrap(i['result']);result(d);i['result']['content'][0]['text']=json.dumps(d)
    if status:i['status']=status
    return i

class StorySelectionOracle(unittest.TestCase):
    def test_native_owner_selection(self):
        self.assertFalse(harness.verify_story_selection([OFFER,{'type':'agentMessage','text':MODEL_RATIONALE},SELECT],awaiting=True))
    def test_explicit_human_choice(self):
        self.assertFalse(harness.verify_story_selection([OFFER,SELECT],expected=EXPECTED))
        self.assertFalse(harness.verify_story_selection([SELECT],expected=EXPECTED))
    def test_pending_offer(self):
        self.assertTrue(harness.verify_story_selection([OFFER],awaiting=True))
    def test_invalid_selections(self):
        bad=[
         ('missing owner offer',[SELECT],None),
         ('implicit event',[OFFER,changed(SELECT,{'event':{'kind':'story'}})],None),
         ('wrong session',[OFFER,changed(SELECT,{'session':'wrong'})],None),
         ('foreign story',[OFFER,changed(SELECT,{'story':'STORY-9999'},lambda d:d['workflow'].update(id='STORY-9999'))],None),
         ('missing readback',[OFFER,changed(SELECT,result=lambda d:d['workflow'].pop('id'))],None),
         ('malformed next',[OFFER,changed(SELECT,{'operation':'fetch-state'})],None),
         ('failed transition',[OFFER,changed(SELECT,status='failed')],None),
         ('incorrect canonical offer',[changed(OFFER,result=lambda d:d['workflow']['storySelection'][0]['request'].update(event={'x':1})),SELECT],None),
         ('unpublished roster',[changed(OFFER,result=lambda d:d['workflow']['publication'].update(items=[])),SELECT],None),
         ('human selected other',[OFFER,SELECT],{'story':STORIES[1],'session':SESSION}),
         ('human response missing transition',[OFFER],EXPECTED),
        ]
        for name,items,expected in bad:
            with self.subTest(name=name),self.assertRaises(harness.QualificationFailure):
                harness.verify_story_selection(items,expected=expected,awaiting=True)

if __name__=='__main__': unittest.main()
