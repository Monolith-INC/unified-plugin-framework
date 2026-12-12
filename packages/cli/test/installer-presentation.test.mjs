import assert from 'node:assert/strict';
import test from 'node:test';
import { installerPresentation } from '../../../scripts/install-release.mjs';

const capture = (env = {}, viewport = { columns: 78, rows: 28 }, interactive = true) => {
  const writes=[];
  const surface=installerPresentation({ env, stderrIsTTY:true, terminalSize:()=>viewport,writeStderr:text=>writes.push(text) },interactive);
  const rows=[];
  let cursor=0;
  const screen=()=> {
    let updated=0;
    for (const write of writes.slice(screen.applied??0)) {
      for (const token of write.match(/\x1b\[[\d;]*[A-Za-z]|[^\x1b\n]+|\n/gu)??[]) {
        if (token==='\n') cursor++;
        else if (token==='\x1b[2K') rows[cursor]='';
        else if (token==='\x1b[J') rows.splice(cursor);
        else if (/^\x1b\[\d+F$/u.test(token)) cursor-=Number(token.slice(2,-1));
        else if (!token.startsWith('\x1b')) rows[cursor]=(rows[cursor]??'')+token;
      }
      updated++;
    }
    screen.applied=(screen.applied??0)+updated;
    return rows.join('\n');
  };
  return { writes, surface, screen };
};
const stage=(state,elapsed=0,action)=>({group:'project',key:'review',label:'Code review',state,elapsed,action});

test('updates one row in place, draws only changed timing, and drops stale/duplicate events',()=>{
  const {writes,surface,screen}=capture({NO_COLOR:''});
  surface.accept('/workspace/project',['codex']);
  surface.event(stage('Running'));
  const initial=writes.length;
  surface.event(stage('Running',4));
  assert.equal(writes.length,initial);
  surface.event(stage('Running',5));
  assert.match(screen(),/Code review +Running +5s/);
  assert.equal((screen().match(/^Project$/gmu)??[]).length,1);
  surface.event(stage('Running',7));
  assert.equal(writes.length,initial+1);
  surface.event(stage('Retrying',0,'Retrying after timeout'));
  assert.match(screen(),/Action: Retrying after timeout/);
  surface.event(stage('Running',0));
  assert.doesNotMatch(screen(),/5s|Retrying/);
  surface.event(stage('Ready'));
  const done=writes.length;
  surface.event(stage('Running',25));
  assert.equal(writes.length,done);
  surface.finish('UPF: setup checks passed');
  assert.match(screen(),/Code review +Ready/);
  assert.equal((screen().match(/Code review/gu)??[]).length,1);
  assert.doesNotMatch(writes.join(''),/ETA unavailable|elapsed 0s|\x1b\[\d+m/u);
});

test('plain mode keeps one start, one genuine action, and one finish without redraw codes',()=>{
  for (const [env,viewport,interactive] of [[{TERM:'dumb'},undefined,true],[{}, {columns:28,rows:10}, true],[{},undefined,false]]) {
    const {writes,surface}=capture(env,viewport,interactive);
    surface.accept('/workspace/project',['codex']);
    surface.event(stage('Running'));
    surface.event(stage('Running',15));
    surface.event(stage('Action needed',0,'Sign in in your browser.'));
    surface.event(stage('Action needed',0,'Sign in in your browser.'));
    surface.finish('UPF: setup needs attention');
    surface.finish('duplicate outcome');
    assert.deepEqual(writes,[
      'Setting up UPF | project | Codex\n',
      'Action: Sign in in your browser.\n',
      '\nUPF: setup needs attention\n',
    ]);
  }
});

test('prompts clear the owned rows; an interrupt never claims completion',()=>{
  const {surface,screen,writes}=capture();
  surface.event({group:'setup',key:'checksum',label:'Verify download',state:'Ready',elapsed:0});
  assert.match(screen(),/Verify download/);
  surface.suspend();
  assert.doesNotMatch(screen(),/Verify download/);
  surface.accept('/workspace/project',['codex']);
  surface.setLog('/workspace/project/.upf-tools/logs/setup.jsonl');
  surface.event(stage('Running',5));
  surface.interrupt();
  surface.finish('success');
  assert.match(writes.join(''),/UPF setup interrupted\. Unfinished: Code review\./);
  assert.match(writes.join(''),/Troubleshooting log:/);
  assert.doesNotMatch(writes.join(''),/success/);
});

test('resizing an active terminal relinquishes its frame without clearing the new viewport',()=>{
  for (const resized of [{ columns:40, rows:28 },{ columns:78, rows:2 }]) {
    const dimensions={columns:78,rows:28};
    const {writes,surface}=capture({},dimensions);
    surface.accept('/workspace/project',['codex']);
    surface.event(stage('Running'));
    const afterFrame=writes.length;
    Object.assign(dimensions,resized);
    surface.event(stage('Running',5));
    surface.event(stage('Ready'));
    surface.finish('UPF: setup checks passed');
    assert.equal(writes.slice(afterFrame).join(''),
      'Live view ended; setup continues below.\n\nUPF: setup checks passed\n');
  }
});

test('resize immediately before the wizard does not erase unrelated rows',()=>{
  const dimensions={columns:78,rows:28};
  const {writes,surface}=capture({},dimensions);
  surface.event({group:'setup',key:'unpack',label:'Unpack verified files',state:'Ready',elapsed:0});
  const afterFrame=writes.length;
  dimensions.rows=2;
  surface.suspend();
  assert.equal(writes.slice(afterFrame).join(''),'Live view ended.\n');
});
