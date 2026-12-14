export const manifest = {
  "id": "paula.calls.messages",
  "name": "Calls and Messages",
  "version": "0.7.1",
  "author": "Paula and ChatGPT",
  "minApiVersion": 4,
  "testedApiVersion": 4,
  "description": "Context-sensitive Calls, Messages and WhatsApp gestures. Keeps the shortcuts menu, separates reactions from message actions, adds reply from chat lists, spam delete and Phone navigation. Reply opens the ordinary message field.",
  "apps": [
    "com.samsung.android.dialer", "com.android.dialer", "com.google.android.dialer",
    "com.samsung.android.messaging", "com.google.android.apps.messaging", "com.android.mms",
    "com.whatsapp", "com.whatsapp.w4b"
  ],
  "permissions": ["screen", "actions", "input", "speech", "dialogs"],
  "commands": [
    {"id":"menu","title":"Calls and Messages shortcuts","menu":true,"gesture":"twoFingerTripleTapAndHold"},
    {"id":"left","title":"Context action: reactions, reply, or Phone navigation","gesture":"threeFingerSwipeLeft"},
    {"id":"right","title":"Context action: message actions, call history, or app shortcut","gesture":"threeFingerSwipeRight"},
    {"id":"spamDelete","title":"Delete focused spam message","gesture":"swipeDown"}
  ]
};

const shortcuts = [
  {"id":"calls","title":"Call history in this app"},
  {"id":"write","title":"Write to this person or group"},
  {"id":"delete","title":"Find Delete for this message or conversation"},
  {"id":"react","title":"Emoji reactions"},
  {"id":"messageActions","title":"Actions for this message"},
  {"id":"new","title":"Start a new conversation"},
  {"id":"phoneChoose","title":"Phone: keypad or contacts"}
];

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const say = message => backtalk.speak(message, {interrupt:true});
const label = node => String(node?.contentDescription || node?.text || node?.hint || '').trim();
const resource = node => String(node?.id || '').split('/').pop();
const available = node => !!node && node.visible !== false && node.enabled !== false;

const isPhone = app => /dialer$/.test(app || '');
const isMessages = app => /messaging|messages|mms/.test(app || '');
const isWhatsApp = app => /^com\.whatsapp/.test(app || '');

function nodes() {
  return backtalk.screen.findAll({}, 200).filter(available);
}

function ancestor(node, predicate) {
  for (let depth = 0; node && depth < 6; depth++, node = node.parent) {
    if (predicate(node)) return node;
    if (node.scrollable) break;
  }
  return null;
}

function isConversation() {
  return !!find('write').length;
}

function isSpamView(app) {
  if (!isMessages(app)) return false;
  const title = String(backtalk.app?.window || '').toLowerCase();
  if (/^(spam|spam (and|&) blocked|blocked and spam)( - messages)?$/.test(title)) return true;
  return nodes().some(n => (n.heading || /title|toolbar/i.test(resource(n))) && /^(spam|spam and blocked|blocked and spam)$/i.test(label(n)));
}

function matches(kind, node) {
  const id = resource(node);
  const name = label(node);
  const role = String(node?.role || '');
  const className = String(node?.className || '');

  if (kind === 'write') {
    return node.editable && !node.password &&
      (/^(entry|compose_message_text|message_edit_text|embedded_text_editor|message_input|input_message|message_text_field)$/i.test(id) ||
       /^(text message|rcs message|chat message|message|enter message|type a message|send a message|write a message)(\u2026|\.\.\.)?$/i.test(String(node.hint || name).trim()));
  }


  const patterns = {
    calls: /^(calls|recents|recent calls|call history|call log)(,.*)?$/i,
    new: /^(new chat|start chat|start a chat|new message|compose|compose new message|start conversation|new conversation)$/i,
    delete: /^(delete|delete messages?|delete conversations?|delete chats?|move to (the )?(bin|trash))$/i,
    keypad: /^(keypad|dial pad|dialpad|phone keypad)$/i,
    contacts: /^(contacts|contact list|people)$/i,
  };

  if (!patterns[kind]) return false;
  return patterns[kind].test(name) && !node.editable &&
    (node.clickable || /button|tab|menuitem/i.test(className + ' ' + role) ||
     /tab|action_|menu_|fab|button|mic|voice|keypad|contact/i.test(id));
}

function find(kind) {
  const query = kind === 'write' ? {className:'EditText'} : {};
  return backtalk.screen.findAll(query, 200).filter(node => available(node) && matches(kind, node));
}

async function showOptions(title, options) {
  if (!options.length) return false;
  if (options.length === 1) {
    const target = options[0].refresh();
    if (target && await target.focus()) {
      say((label(target) || 'Option') + '. Double tap to activate.');
      return true;
    }
    return false;
  }
  const index = await backtalk.ui.choose(title,
    options.map((node, i) => ({value:String(i), label:label(node) || 'Option ' + (i + 1)})));
  if (index == null) return true;
  await pause(200);
  const target = options[Number(index)]?.refresh();
  if (!available(target)) return say('The options changed. Try again.');
  if (await target.focus()) say((label(target) || 'Option') + '. Double tap to activate.');
  else say('Could not move focus. Explore the available controls.');
  return true;
}

// Reply never runs a message action. Leave the draft and cursor alone.
async function enterComposer(app, windowId) {
  for (let attempt=0; attempt<12; attempt++) {
    if (attempt) await pause(150);
    const root=backtalk.screen.root();
    if (!root || root.packageName !== app) continue;
    if (windowId != null && root.windowId !== windowId) break;
    const fields=find('write').filter(n=>n.packageName===app && n.windowId===root.windowId);
    const field=fields.find(n=>n.focused) || (fields.length===1 ? fields[0] : null);
    if (!field) continue;
    await field.focus();
    const current=field.refresh();
    if (!available(current) || current.packageName!==app || current.windowId!==root.windowId ||
        !matches('write',current) || backtalk.screen.root()?.packageName!==app) break;
    if (current.focused || await current.click()) return;
    const retry=current.refresh();
    if (available(retry) && matches('write',retry) && retry.packageName===app &&
        retry.windowId===root.windowId && await retry.perform(1)) return;
    return say('Message field. Double tap to edit.');
  }
  say('Could not find the message field in this conversation.');
}

async function openConversationAndFocus(original, app) {
  if (isConversation()) return enterComposer(app);
  const item = original?.refresh();
  if (!available(item) || item.packageName !== app || item.editable) {
    return say('Focus a conversation in the message list first.');
  }

  let row = ancestor(item, n => n.clickable &&
    /conversation|chat_row|contact_row|thread_item|chat_list_item|conversation_list|row/i.test(resource(n)));

  if (!row) row = ancestor(item, n => n.clickable && n.longClickable && !n.scrollable &&
    !/button|menu|toolbar|avatar|fab/i.test(resource(n) + n.className));
  if (!row || !await row.click()) return say('I could not open that conversation.');

  await pause(180);
  return enterComposer(app);
}

async function openSelection(original, app) {
  const item = original?.refresh();
  if (!available(item) || item.packageName !== app || item.editable) {
    say('Focus a message first.');
    return false;
  }
  const selectable = ancestor(item, n => n.longClickable);
  if (!selectable || !await selectable.longClick()) {
    say('I could not select that message.');
    return false;
  }
  await pause(450);
  return true;
}

// Choose first. Only request Android's selection UI if no direct action exists.
const reactionsList = [
  ['Thumbs up','\u{1f44d}','like'], ['Heart','\u{2764}\ufe0f','\u2764','love','red heart'],
  ['Laugh','\u{1f602}','face with tears of joy','haha','laughing face'],
  ['Surprised','\u{1f62e}','wow','face with open mouth'],
  ['Sad','\u{1f622}','crying face'], ['Folded hands','\u{1f64f}','thanks'],
  ['Thumbs down','\u{1f44e}','dislike'], ['Angry','\u{1f621}','enraged face','pouting face']
];
const actionsList = [
  ['Reply'], ['Copy text','copy','copy message text'],
  ['Forward','forward message'], ['Star','star message'], ['Unstar','unstar message'],
  ['Share','share message'], ['Details','message details','message info','info','view details'],
  ['Edit','edit message'], ['Delete','delete message','delete selected message']
];
const googleMessages = 'com.google.android.apps.messaging';
const moreReactions = ['More reactions','open full reaction tray','add reaction','more emoji reactions'];
// Match the quick choices exposed on the S23. Extra emoji use the app's own picker.
const whatsappReactions = [...reactionsList.slice(0,6),
  ['Clapping hands','\u{1f44f}','clap','applause'],moreReactions];
const whatsappMore = ['More options','more','more actions'];
const googleReactions = [...reactionsList.slice(0,5), ['Pouting face',...reactionsList[7]], moreReactions];
const googleActions = [actionsList[0], actionsList[2], actionsList[1], actionsList[3],
  actionsList[4], actionsList[8], ['Select more'], ['Info','message info','details','message details']];
const clean = s => String(s || '').toLowerCase().replace(/\ufe0f/g,'').trim();
function equivalent(text, group, emoji) {
  let s = clean(text).replace(/, (button|menu item)$/,'');
  if (emoji) s = s.replace(/^(react (?:to (?:this )?message )?with |reaction[: ]+|send reaction )/,'').replace(/ (reaction|emoji)$/,'');
  return group.some(v => clean(v) === s);
}
function direct(n, group, emoji) {
  for (let i=0; n && i<5 && !n.scrollable; i++,n=n.parent) {
    const a = (n.actions || []).find(a => a.id > 65536 &&
      equivalent(a.label,group,emoji) && (!emoji || /react|emoji/i.test(a.label) || /[\u2600-\u27ff\ud800-\udbff]/.test(a.label)));
    if (a) return {owner:n, id:a.id};
  }
}
// Compose exposes menu labels separately from their clickable containers.
// Never climb to a conversation row, a message bubble or the full-screen overlay.
// WhatsApp can place the reactions in a popup above the conversation.
function whatsToolbar(chat,app) {
  try {
    const current=chat.refresh();
    if (!current || current.packageName!==app || current.windowId!==chat.windowId) return [];
    const bar=current.find({id:'action_mode_bar'});
    if (bar && bar.visible!==false) return bar.findAll({},36);
    return current.findAll({className:'ActionMenuItemView'},12);
  } catch (_) { return []; }
}
function whatsAction(entries,group,app,overflow=false) {
  for (const n of entries) {
    if (!available(n) || n.packageName!==app || n.editable) continue;
    const more=group===whatsappMore && resource(n)==='menuitem_overflow';
    if (!more && ![n.text,n.contentDescription].some(t=>equivalent(t,group,false))) continue;
    const owner=n.clickable ? n : n.parent;
    if (!available(owner) || !owner.clickable || owner.editable || owner.scrollable ||
        owner.packageName!==app || owner.windowId!==n.windowId) continue;
    if (overflow && !/menuitem|listmenu|menu_item|dropdown|popup/i.test(
      owner.className+' '+owner.role+' '+resource(owner)+' '+owner.parent?.className) &&
      !(resource(n)==='title' && /ListView/.test(owner.parent?.className))) continue;
    return owner;
  }
}
async function whatsActionMenu(chat,group,app) {
  for (const ms of [240,350,550,700]) {
    await pause(ms);
    if (backtalk.screen.root()?.packageName!==app) return;
    let entries=whatsToolbar(chat,app);
    if (!entries.length) entries=backtalk.screen.findAll({inside:{id:'action_mode_bar'}},36);
    const target=whatsAction(entries,group,app);
    if (target) {
      if (!await target.click()) say('Could not activate '+group[0]+'. Press Back to cancel.');
      return;
    }
    if (ms<350 || !['Copy text','Share','Details','Edit'].includes(group[0])) continue;
    const more=whatsAction(entries,whatsappMore,app);
    if (!more) continue;
    if (!await more.click()) break;
    for (const delay of [240,400,600]) {
      await pause(delay);
      if (backtalk.screen.root()?.packageName!==app) return;
      const item=whatsAction(backtalk.screen.findAll({},70),group,app,true);
      if (!item) continue;
      if (!await item.click()) say('Could not activate '+group[0]+'.');
      return;
    }
    return say(group[0]+' was not found. Explore More options or press Back.');
  }
  say(group[0]+' was not found in the message toolbar. Press Back to cancel.');
}
function menuTarget(group, emoji, app) {
  const entries=backtalk.screen.findAll({},200);
  if (isWhatsApp(app)) {
    const query=emoji ? {textContains:group===moreReactions?'reaction':'React with'} : {clickable:true};
    entries.unshift(...backtalk.screen.findAll(query,60));
    const f=backtalk.screen.focused();
    if (f && f.packageName===app && f.windowId!==backtalk.screen.root()?.windowId) {
      let popup=f;
      for (let i=0;i<15;i++) {
        const p=popup.parent;
        if (!p || p.windowId!==f.windowId || p.packageName!==app) break;
        popup=p;
      }
      try {
        if (popup.findAll) entries.unshift(...popup.findAll({},70));
      } catch (_) { /* The other window may have closed. */ }
    }
  }
  for (const n of entries) {
    if (!available(n) || n.packageName!==app || n.editable) continue;
    const names=[n.contentDescription,n.text].filter(Boolean);
    if (isWhatsApp(app) && emoji && !/reaction|emoji/i.test(resource(n)+' '+resource(n.parent)) &&
        !names.some(t=>/^(react with |more reactions$|open full reaction tray$)/i.test(t))) continue;
    if (isWhatsApp(app) && /^(reactions_plus_button|quick_reaction_add_button)$/.test(resource(n))) names.push('More reactions');
    if (!names.some(t=>equivalent(t,group,emoji))) continue;
    const id=resource(n);
    if (/message_text|message_body|bubble|chat_row|conversation_row|quoted/i.test(id)) continue;
    const owner=n.clickable ? n : n.parent;
    if (!available(owner) || !owner.clickable || owner.editable ||
        owner.packageName!==app || owner.scrollable || owner.windowId!==n.windowId) continue;
    if (/message_text|message_body|bubble|chat_row|conversation_row|quoted/i.test(resource(owner))) continue;
    const explicitlyReaction=names.some(t=>/^(react with |more reactions$|open full reaction tray$)/i.test(t));
    const nativeControl=/button|menuitem/i.test(owner.className+' '+owner.role) ||
      /action_|menu_|toolbar|reaction_tray|reaction_picker|quick_reaction|reactions_plus/i.test(resource(owner));
    if (emoji) {
      if (!explicitlyReaction && !nativeControl) continue;
    } else {
      const list=owner.parent;
      const popupRow=owner!==n && !owner.longClickable &&
        /TextView$/.test(n.className) && /\.ScrollView$/.test(list?.className||'');
      const toolbarItem=isWhatsApp(app) && /^(menuitem_|action_mode_)/.test(resource(owner));
      if (!popupRow && !nativeControl && !toolbarItem) continue;
    }
    return owner;
  }
  return null;
}
async function messageMenu(original,app,emoji) {
  if (!original || original.packageName !== app || original.editable || !isConversation())
    return say('Focus a message in a conversation first.');
  const choices = app === googleMessages
    ? (emoji ? googleReactions : googleActions)
    : isWhatsApp(app) ? (emoji ? whatsappReactions : [...actionsList,whatsappMore])
    : (emoji ? [...reactionsList,moreReactions] : actionsList);
  const value = await backtalk.ui.choose(emoji ? 'Reactions' : 'Message actions',
    choices.map((g,i)=>({label:g[0],value:String(i)})));
  if (value == null) return;
  const group = choices[Number(value)];
  if (!group) return;
  if (!emoji && group[0] === 'Reply') {
    await pause(240);
    return enterComposer(app, original.windowId);
  }
  const deleting = group[0] === 'Delete';
  if (deleting && !await backtalk.ui.confirm('Delete the focused message?',{title:'Delete message',ok:'Delete',cancel:'Cancel'})) return;
  await pause(240);
  const n = original.refresh();
  if (!available(n) || n.packageName !== app || backtalk.screen.root()?.packageName !== app ||
      n.windowId !== original.windowId || label(n) !== label(original) || !isConversation())
    return say('The message changed. Focus it again.');
  const chat = backtalk.screen.root();
  const action = app===googleMessages || (isWhatsApp(app) && group===whatsappMore) ? null : direct(n,group,emoji);
  if (action && await action.owner.perform(action.id)) return;
  const row = ancestor(n,x=>x.longClickable && !x.scrollable && x.packageName===app);
  if (!row || row.selected || row.checked || !await row.longClick())
    return say('Could not select this message. Press Back if a selection is open.');
  if (isWhatsApp(app) && !emoji) return whatsActionMenu(chat,group,app);
  for (const ms of [260,350,550,750]) {
    await pause(ms);
    if (backtalk.screen.root()?.packageName !== app) return;
    const target = menuTarget(group,emoji,app);
    if (!target) continue;
    // The validated child supplied the label. Activate its parent only once.
    if (!await target.click()) say('Could not activate ' + group[0] + '. Press Back to cancel.');
    return;
  }
  say(group[0] + ' was not found. Press Back to close the message menu.');
}

async function spamDelete(original, app) {
  if (!isSpamView(app)) return false;

  let deleteNow = find('delete');
  if (deleteNow.length) {
    await showOptions('Delete', deleteNow);
    return true;
  }

  if (!await openSelection(original, app)) return true;
  deleteNow = find('delete');
  if (!deleteNow.length) return say('The spam message is selected, but Delete was not exposed.');
  await showOptions('Delete', deleteNow);
  return true;
}

async function phoneChoose() {
  const keypad = find('keypad');
  const contacts = find('contacts');

  const choices = [];
  if (keypad.length) choices.push({value:'keypad', label:'Keypad'});
  if (contacts.length) choices.push({value:'contacts', label:'Contacts'});

  if (!choices.length) return say('I could not find Keypad or Contacts on this Phone screen.');

  const choice = choices.length === 1 ? choices[0].value :
    await backtalk.ui.choose('Phone', choices);

  if (!choice) return;
  const target = (choice === 'keypad' ? keypad : contacts)[0]?.refresh?.() || (choice === 'keypad' ? keypad : contacts)[0];
  if (!target) return;
  const button = ancestor(target, n => n.clickable) || target;
  if (!await button.click()) {
    await target.focus();
    say((choice === 'keypad' ? 'Keypad' : 'Contacts') + '. Double tap to activate.');
  }
}

async function calls() {
  const options = find('calls');
  if (!options.length) return say('Go back to the main Phone screen and try again.');
  const target = options[0];
  const button = ancestor(target, n => n.clickable) || target;
  if (!await button.click()) await target.focus();
}

async function newConversation() {
  const options = find('new');
  if (!options.length) return say('I could not find the new conversation control.');
  const target = options[0];
  const button = ancestor(target, n => n.clickable) || target;
  if (!await button.click()) await target.focus();
}

async function deleteFocused(original, app) {
  let options = find('delete');
  if (options.length) return showOptions('Delete', options);
  if (!await openSelection(original, app)) return;
  options = find('delete');
  if (!options.length) return say('The item is selected, but Delete was not exposed.');
  await showOptions('Delete', options);
}

async function run(kind, original, app) {
  if (kind === 'menu') {
    kind = await backtalk.ui.choose('Shortcuts', shortcuts.map(command =>
      ({value:command.id, label:command.title})));
    if (!kind) return;
    await pause(250);
  }

  if (backtalk.screen.root()?.packageName !== app) {
    return say('Return to the original app and try again.');
  }

  if (kind === 'calls') return calls();
  if (kind === 'phoneChoose') return phoneChoose();
  if (kind === 'new') return newConversation();
  if (kind === 'write') return openConversationAndFocus(original, app);
  if (kind === 'delete') return deleteFocused(original, app);
  if (kind === 'react') return messageMenu(original, app, true);
  if (kind === 'messageActions') return messageMenu(original, app, false);
}

function resolveSwipe(direction, app) {
  if (isPhone(app)) return direction === 'right' ? 'calls' : 'phoneChoose';

  if (isConversation()) {
    return direction === 'left' ? 'react' : 'messageActions';
  }

  // In the message/conversation list, swipe left opens the focused conversation
  // and puts focus in its message field so the user can reply immediately.
  if (direction === 'left' && (isMessages(app) || isWhatsApp(app))) return 'write';

  // Preserve the useful existing right-swipe behaviour outside a conversation.
  if (direction === 'right') {
    if (find('calls').length) return 'calls';
    if (find('new').length) return 'new';
  }
  return null;
}

let busy = false;

for (const command of manifest.commands) {
  backtalk.onCommand(command.id, event => {
    if (busy) return command.id !== 'spamDelete';

    const app = backtalk.screen.root()?.packageName;
    if (!manifest.apps.includes(app)) return false;

    const original = event?.node || backtalk.screen.focused();

    // A normal one-finger swipe down must remain BackTalk's own gesture everywhere
    // except the Messages spam/blocked view requested by the user.
    if (command.id === 'spamDelete') {
      if (!isSpamView(app)) return false;
      busy = true;
      Promise.resolve(spamDelete(original, app))
        .catch(() => say('The screen changed. Focus the spam message and try again.'))
        .finally(() => { busy = false; });
      return true;
    }


    const swipe = command.id === 'left' || command.id === 'right';
    const action = swipe ? resolveSwipe(command.id, app) : command.id;
    if (!action) return false;

    busy = true;
    Promise.resolve(run(action, original, app))
      .catch(() => say('The screen changed. Focus the item and try again.'))
      .finally(() => { busy = false; });
    return true;
  });
}








