import { choiceBlueprint, type ChoiceCanvasPort } from '@agent-plugins/workflows';

export const choiceMime = 'text/html;profile=mcp-app';
// Resource revision is independent of the compatible decision schema. Hosts may
// cache an earlier iframe by URI, so a changed interface must get a new URI.
export const choiceUri = `ui://upf/${choiceBlueprint.id}/v${choiceBlueprint.version}-r2.html`;
export const entryTool = 'upf_discovery_entry';
export const showChoiceTool = 'upf_show_discovery_choice';
export const submitTool = 'upf_submit_discovery_choice';

/** MCP Apps loads the static resource and sends the authoritative view as structured data. */
export const choiceApp: ChoiceCanvasPort<Readonly<Record<string, unknown>>> = {
  present: (blueprint, view) => ({ choice: { ...view, blueprint: blueprint.id, version: blueprint.version } }),
};

export const choiceHtml = `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Discovery choice</title>
<style>
  :root { color-scheme: light dark; font: 15px/1.45 system-ui,sans-serif; }
  * { box-sizing: border-box; }
  body { margin: 0; color: CanvasText; background: Canvas; }
  main { max-width: 42rem; min-width: 0; padding: .8rem 1rem; margin: auto; overflow-wrap: anywhere; }
  body[data-collapsed] { background: transparent; }
  body[data-collapsed] main { display: none; }
  h1 { margin: 0 0 .5rem; font-size: 1.24rem; }
  fieldset { border: 0; padding: 0; display: grid; gap: .15rem; }
  fieldset fieldset { margin: .3rem 0; }
  fieldset fieldset legend { font-weight: 600; }
  .option { display: grid; grid-template-columns: auto 1fr; gap: .65rem; padding: .42rem; align-items: start; }
  .option small { display: block; opacity: .79; }
  .option input { margin-top: .27rem; accent-color: AccentColor; }
  .actions { display: flex; flex-wrap: wrap; gap: .6rem; padding: .7rem 0 0; }
  .review { white-space: pre-wrap; overflow-wrap: anywhere; }
  .publication { display: grid; gap: .85rem; }
  .publication h1 { line-height: 1.3; margin: 0; }
  .publication p { margin: 0; }
  .publication .destination, .publication .tree { border: 1px solid GrayText; border-radius: .6rem; padding: .8rem; min-width: 0; }
  .publication small { display: block; opacity: .82; }
  .publication .kind { font-size: .76rem; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; }
  .publication ol { list-style: none; padding: 0; margin: 0; }
  .publication li { margin-top: .65rem; min-width: 0; }
  .publication li ol { margin-left: .45rem; padding-left: .6rem; border-left: 1px solid GrayText; }
  .publication .primary { background: AccentColor; color: AccentColorText; font-weight: 600; }
  .publication button { white-space: normal; max-width: 100%; min-height: 2.5rem; text-align: center; }
  .publication button:disabled { opacity: .6; }
  .publication details { font-size: .85rem; }
  .publication code { overflow-wrap: anywhere; }
  .publication .notice { border-radius: .45rem; padding: .7rem .8rem; background: color-mix(in srgb, AccentColor 12%, Canvas); }
  .publication .notice[data-busy=true]::before { display: inline-block; content: ''; height: .85rem; width: .85rem; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; margin-right: .55rem; animation: spin .9s linear infinite; vertical-align: -.1em; }
  @keyframes spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .publication .notice[data-busy=true]::before { animation: none; } }
  @media(max-width: 28rem) { .publication .actions { display: grid; } .publication button { width: 100%; } }
  button, input[type=text] { font: inherit; padding: .36rem .58rem; }
  button { border: 1px solid GrayText; border-radius: .35rem; }
  button[type=submit]:enabled { background: AccentColor; color: AccentColorText; }
  input[type=text] { width: 100%; margin: .4rem 0 0; }
  [hidden] { display: none !important; }
  .sr { position: absolute; clip-path: inset(50%); width: 1px; height: 1px; overflow: hidden; }
</style>
<main><div id="view"></div><p id="status" role="status" hidden></p></main>
<script>
(() => {
  const view = document.getElementById('view');
  const status = document.getElementById('status');
  const pending = new Map();
  const send = (method, params, id) => parent.postMessage({ jsonrpc: '2.0', method, params, ...(id === undefined ? {} : { id }) }, '*');
  const call = (method, params) => new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    pending.set(id, { resolve, reject });
    send(method, params, id);
  });
  const node = (tag, text) => { const el = document.createElement(tag); if (text !== undefined) el.textContent = text; return el; };
  const say = message => { status.hidden = false; status.textContent = message; };
  const collapse = () => {
    view.replaceChildren();
    status.hidden = true;
    document.body.dataset.collapsed = 'true';
    send('ui/notifications/size-changed', { height: 1 });
  };
  const renderPublication = payload => {
    const {choice, state} = payload;
    const publication = choice.publication;
    const panel = node('section');
    panel.className = 'publication';
    const title = node('h1', choice.title);
    const explanation = node('p', 'Your Agile review is complete. Publish only these reviewed work items to the configured local tracker. This does not mark a Story Ready or Start implementation.');
    const destination = node('div');
    destination.className = 'destination';
    destination.append(node('strong', 'Destination · Local board'), node('small', 'Project: ' + publication.destination.project), node('small', 'Board: ' + publication.destination.board));
    const tree = node('div');
    tree.className = 'tree';
    const kinds = ['epic', 'feature', 'user_story', 'task', 'bug'];
    const label = kind => ({epic:'Epic',feature:'Feature',user_story:'Story',task:'Task',bug:'Bug'})[kind] || kind;
    const countLabel = (kind, count) => count + ' ' + (count === 1 ? label(kind) : kind === 'user_story' ? 'Stories' : label(kind) + 's');
    tree.append(node('strong', publication.items.length + ' work items · ' + kinds.map(kind => [kind,publication.items.filter(row => row.kind === kind).length]).filter(([, count]) => count > 0).map(([kind,count]) => countLabel(kind,count)).join(' · ')));
    const resize = () => send('ui/notifications/size-changed', {height:document.documentElement.scrollHeight});
    const renderRows = parentRef => {
      const list = node('ol');
      publication.items.filter(item => item.parent === parentRef).forEach(item => {
        const row = node('li');
        const kind = node('small', label(item.kind));
        kind.className = 'kind';
        row.append(kind, node('span', item.title));
        const children = publication.items.filter(child => child.parent === item.ref);
        if (children.length > 0 && children.every(child => child.kind === 'task')) {
          // The prior Agile review contains every Task. Keep the publication card
          // concise, with each Story's exact Task titles available on demand.
          const group = node('details');
          group.append(node('summary', countLabel('task',children.length)), renderRows(item.ref));
          group.addEventListener('toggle',resize);
          row.append(group);
        } else if (children.length > 0) row.append(renderRows(item.ref));
        list.append(row);
      });
      return list;
    };
    tree.append(renderRows(null));
    const details = node('details');
    const code = node('code', publication.approvalDigest);
    details.append(node('summary','Exact approval revision'), code);
    const actions = node('div');
    actions.className = 'actions';
    const notice = node('p');
    notice.className = 'notice'; notice.hidden = true; notice.setAttribute('role','status'); notice.setAttribute('aria-live','polite');
    details.addEventListener('toggle',resize);
    const update = (message,busy = false) => {
      notice.hidden = false; notice.textContent = message; notice.dataset.busy = String(busy);
      panel.setAttribute('aria-busy',String(busy)); resize();
    };
    const buttons = choice.options.map(option => {
      const button = node('button',option.label);
      button.type = 'button';
      if (option.key === 'apply') button.className = 'primary';
      return {button,key:option.key};
    });
    const notify = message => call('ui/message',{role:'user',content:[{type:'text',text:message}]}).catch(() => {
      notice.textContent += ' If chat does not continue, resume this saved session in chat. Do not submit publication again.'; resize();
    });
    const resume = ' Resume the existing session ' + state.session + ' with operation next; do not repeat approval or an uncertain publication.';
    let submitted = false;
    const save = async key => {
      if (submitted) return;
      submitted = true;
      buttons.forEach(({button}) => {button.disabled = true;});
      update(key === 'apply' ? 'Publishing reviewed work items… Waiting for the native tracker read-back.' : 'Saving your decision to keep drafts locally…',true);
      try {
        const result = await call('tools/call',{name:'${submitTool}',arguments:{session:state.session,instance:choice.instance,...(choice.chat ? {chat:choice.chat} : {}),keys:[key]}});
        const data = result.structuredContent || {};
        const receipt = data.publicationCompleted;
        if (!result.isError && key === 'apply' && receipt?.approvalDigest === publication.approvalDigest && receipt.items?.length === publication.items.length
          && publication.items.every(item => receipt.items.some(row => row.ref === item.ref))) {
          update('Published ' + receipt.items.length + ' work items to the local board. Native tracker read-back verified.');
          void notify('Native CWP publication completed and read-back verified for ' + receipt.items.length + ' work items.' + resume);
          return;
        }
        if (!result.isError && key === 'reject' && data.workflow?.next === 'publication-declined') {
          update('Drafts kept locally. No publication authorized.');
          return;
        }
        if (!result.isError && data.choice?.publication?.approvalDigest && data.choice.publication.approvalDigest !== publication.approvalDigest) {
          render(data); say('The exact batch or destination changed. Review the new preview before publishing.'); resize();
          return;
        }
        update(typeof data.instruction === 'string' ? data.instruction : 'Publication outcome could not be confirmed. Resume the saved session to check native tracker read-back; do not publish again.');
      } catch {
        update('Publication outcome could not be confirmed. Resume the saved session to check native tracker read-back; do not publish again.');
      }
      void notify('Publication outcome unconfirmed.' + resume);
    };
    buttons.forEach(({button,key}) => button.addEventListener('click',() => void save(key)));
    actions.append(...buttons.map(({button}) => button));
    panel.append(title,explanation,destination,tree,actions,notice,details);
    view.replaceChildren(panel); status.hidden = true; resize();
  };
  const render = payload => {
    const { choice, state, entry } = payload || {};
    if (!choice || !state) {
      collapse();
      return;
    }
    delete document.body.dataset.collapsed;
    if (choice.publication) { renderPublication(payload); return; }
    const title = node('h1', choice.title);
    const form = node('form');
    const list = node('fieldset');
    const legend = node('legend', choice.title);
    legend.className = 'sr';
    list.append(legend);
    const option = ({ key, label, description, recommended, customOption }) => {
      const row = node('div');
      const labelNode = node('label');
      labelNode.className = 'option';
      const input = node('input');
      input.type = choice.multiple ? 'checkbox' : 'radio';
      input.name = customOption && choice.multiple ? 'customChoice' : 'choice';
      input.value = key;
      if (customOption) input.dataset.customOption = 'true';
      const texts = node('span');
      texts.append(node('strong', label + (recommended ? ' · ' + (choice.recommendedLabel || 'Recommended') : '')));
      if (description) texts.append(node('small', description));
      labelNode.append(input, texts);
      row.append(labelNode);
      if (choice.ideaGroup && !customOption) {
        const comment = node('input');
        comment.type = 'text';
        comment.dataset.ideaComment = key;
        comment.setAttribute('aria-label', (choice.recommendedLabel === 'Recomendado' ? 'Comentário sobre ' : 'Comment on ') + label);
        comment.placeholder = choice.recommendedLabel === 'Recomendado' ? 'Comentário opcional' : 'Optional comment';
        row.append(comment);
      }
      return row;
    };
    const grouped = choice.multiple && choice.options.length > 4;
    if (grouped) {
      const groups = [];
      choice.options.forEach((item) => {
        const previous = groups[groups.length - 1];
        if (!previous || previous.name !== item.group || previous.options.length === 4)
          groups.push({ name: item.group, options: [item] });
        else previous.options.push(item);
      });
      groups.forEach((group, index) => {
        const section = node('fieldset');
        section.append(node('legend', group.name || 'Options ' + (index + 1)));
        section.append(...group.options.map(option));
        list.append(section);
      });
    } else list.append(...choice.options.map(option));
    const custom = node('input');
    custom.type = 'text';
    custom.setAttribute('aria-label', choice.customLabel || 'Custom answer');
    if (choice.customLabel) list.append(option({ key: '', label: choice.customLabel, customOption: true }));
    custom.hidden = true;
    const actions = node('div');
    actions.className = 'actions';
    const submit = node('button', choice.continueLabel);
    submit.type = 'submit';
    submit.disabled = true;
    const skip = node('button', choice.skipLabel);
    skip.type = 'button';
    skip.hidden = !choice.skipLabel;
    const selected = () => [...list.querySelectorAll('input:checked')];
    const hasCustom = (inputs) => inputs.some(input => input.dataset.customOption === 'true');
    const update = () => {
      const keys = selected();
      custom.hidden = !hasCustom(keys);
      submit.disabled = keys.length === 0 || (!custom.hidden && !custom.value.trim());
    };
    const finish = async data => {
      if (data.answerRecorded) {
        collapse();
        await call('ui/message', { role: 'user', content: [{ type: 'text', text: 'Continue Discovery with my saved choices.' }] }).catch(() => {
          delete document.body.dataset.collapsed;
          say('Choice saved. Continue Discovery with your saved choices in chat.');
          send('ui/notifications/size-changed', { height: document.documentElement.scrollHeight });
        });
        return;
      }
      if (data.choice) {
        render(data);
        return;
      }
      if (data.kind === 'invalid-event' && data.state?.pending?.instance === choice.instance) {
        say('Choose a single menu action or one or more methods.');
        enable();
        return;
      }
      say('This choice is no longer current. Resume the recorded decision in chat.');
    };
    const enable = () => {
      list.disabled = false;
      custom.disabled = false;
      actions.querySelectorAll('button').forEach(button => { button.disabled = false; });
      update();
    };
    const save = async inputs => {
      list.disabled = true;
      custom.disabled = true;
      submit.disabled = true;
      actions.querySelectorAll('button').forEach(button => { button.disabled = true; });
      try {
        const result = await call('tools/call', { name: '${submitTool}', arguments: {
          session: state.session, instance: choice.instance, ...(choice.chat ? { chat: choice.chat } : {}), keys: inputs.filter(input => input.dataset.customOption !== 'true').map(input => input.value),
          ...(hasCustom(inputs) ? { custom: custom.value } : {}),
          ...(choice.ideaGroup ? { comments: Object.fromEntries([...list.querySelectorAll('[data-idea-comment]')]
            .filter(input => input.value.trim()).map(input => [input.dataset.ideaComment, input.value])) } : {}),
        } });
        if (result.isError) throw new Error('The host reported a failed submission');
        await finish(result.structuredContent || {});
      } catch {
        say('Could not submit this choice. Try again or resume in chat.');
        enable();
      }
    };
    form.addEventListener('input', update);
    const submitAnswer = event => { event.preventDefault(); if (!submit.disabled) void save(selected()); };
    submit.addEventListener('click', submitAnswer);
    form.addEventListener('submit', submitAnswer);
    skip.addEventListener('click', () => { if (!skip.disabled) void save([]); });
    if (choice.multiple) {
      const all = node('button', choice.recommendedLabel === 'Recomendado' ? 'Selecionar tudo' : 'Select all');
      all.type = 'button';
      all.addEventListener('click', () => {
        list.querySelectorAll('input[name=choice]').forEach(input => { input.checked = true; });
        update();
      });
      const clear = node('button', choice.recommendedLabel === 'Recomendado' ? 'Limpar seleção' : 'Clear selection');
      clear.type = 'button';
      clear.addEventListener('click', () => {
        list.querySelectorAll('input').forEach(input => { input.checked = false; });
        custom.value = '';
        update();
      });
      actions.append(all, clear);
    }
    actions.append(submit, skip);
    form.append(list, custom, actions);
    const review = choice.review;
    const material = review && node('p', review.material.startsWith('[Saved design](')
      ? 'Open the saved design in chat.' : review.material);
    const revision = review && node('p', 'Revision ' + review.revision);
    if (review) {
      material.className = revision.className = 'review';
      view.replaceChildren(title, material, revision, form);
    } else view.replaceChildren(title, form);
    status.hidden = true;
    if (entry && entry.clarification) say('Your approach was recorded. Clarify it in chat or choose a listed approach.');
    send('ui/notifications/size-changed', { height: document.documentElement.scrollHeight });
  };
  window.addEventListener('message', event => {
    if (event.source !== parent || event.data?.jsonrpc !== '2.0') return;
    const msg = event.data;
    const reply = pending.get(msg.id);
    if (reply) {
      pending.delete(msg.id);
      if (msg.error) reply.reject(msg.error); else reply.resolve(msg.result);
    } else if (msg.method === 'ui/notifications/tool-result') {
      render(msg.params?.structuredContent);
    }
  });
  call('ui/initialize', { protocolVersion: '2026-01-26', appInfo: { name: 'UPF Discovery choice', version: '1.0.0' }, appCapabilities: {} })
    .then(() => send('ui/notifications/initialized', {})).catch(() => say('Open the recorded Discovery question in chat.'));
})();
</script></html>`;
