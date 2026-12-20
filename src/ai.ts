import { mountDropdown, syncDropdown } from './dropdown.js';
import { desktopBridge } from './desktop.js';
import type { Note } from './model.js';

type Context = Pick<Note,'title'|'body'>;
type Provider = 'ollama'|'openai';
const defaults: Record<Provider,string> = {ollama:'qwen2.5:7b',openai:'gpt-6.1-terra'};

function node<K extends keyof HTMLElementTagNameMap>(tag:K, text?:string, className?:string):HTMLElementTagNameMap[K] {
  const result = document.createElement(tag);
  if (text !== undefined) result.textContent = text;
  if (className) result.className = className;
  return result;
}
function action(title:string, onClick:()=>void, className?:string) {
  const button = node('button',title,className);
  button.type = 'button';
  button.addEventListener('click',onClick);
  return button;
}
function labeled(title:string, control:HTMLElement) {
  const label = node('label',title,'ai-field');
  label.append(control);
  return label;
}

async function copyText(text: string) {
  if (desktopBridge) { await desktopBridge.postMessage({action:'clipboard',text}); return; }
  await navigator.clipboard.writeText(text);
}

async function askProvider(request: object, signal: AbortSignal): Promise<{text?:string;error?:string} | null> {
  if (desktopBridge) {
    const id = crypto.randomUUID();
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const bridge = desktopBridge;
    const cancel = () => { void bridge.postMessage({action:'cancelAI',id}).catch(()=>{}); };
    signal.addEventListener('abort',cancel,{once:true});
    try {
      return await desktopBridge.postMessage({action:'ai',id,request}) as {text?:string;error?:string} | null;
    } finally { signal.removeEventListener('abort',cancel); }
  }
  const response = await fetch('/api/ai',{
    method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},signal,
    body:JSON.stringify(request),
  });
  return await response.json().catch(()=>null);
}

export class AIPanel {
  private note:Context|null = null;
  private provider = node('select');
  private model = node('input');
  private key = node('input');
  private task = node('textarea');
  private output = node('textarea');
  private noteSummary = node('summary');
  private noteText = node('pre');
  private status = node('p',undefined,'ai-status');
  private privacy = node('p',undefined,'ai-privacy');
  private keyField:HTMLLabelElement;
  private sendButton:HTMLButtonElement;
  private manualButton:HTMLButtonElement;
  private outputField:HTMLLabelElement;
  private copyResult:HTMLButtonElement;
  private controllers:Partial<Record<Provider,string>> = {};
  private providerName:Provider = 'ollama';
  private inProgress:AbortController|null = null;
  private closed = true;

  constructor(private readonly host:HTMLDialogElement) {
    host.classList.add('thread-ai');
    host.setAttribute('aria-labelledby','thread-ai-title');
    const heading = node('div',undefined,'ai-heading');
    const headingText = node('div');
    const title = node('h2','AI assistant');
    title.id = 'thread-ai-title';
    headingText.append(title,node('p','Draft from one note. Nothing changes until you edit it yourself.','ai-muted'));
    heading.append(headingText, action('Close',()=>this.host.close(),'ai-subtle'));

    const context = node('details',undefined,'ai-context');
    context.append(this.noteSummary,this.noteText);
    this.noteText.tabIndex = 0;

    this.task.maxLength = 2000;
    this.task.rows = 3;
    this.task.placeholder = 'For example: turn this into a short release checklist.';
    this.task.setAttribute('autocapitalize','sentences');
    const presets = node('div',undefined,'ai-presets');
    for (const [label,task] of [
      ['Summarize','Summarize this note in 5 concise bullets.'],
      ['Next steps','Extract the next steps from this note. Separate stated actions from suggestions.'],
      ['Rewrite','Rewrite this note for clarity while preserving its facts.'],
    ]) presets.append(action(label,()=>{this.task.value=task; this.task.focus();}));

    const settings = node('div',undefined,'ai-settings');
    for (const [key,label] of [['ollama','Ollama · local'],['openai','OpenAI · API']]) {
      const option = node('option',label);
      option.value = key;
      this.provider.append(option);
    }
    this.provider.addEventListener('change',()=>{
      this.controllers[this.providerName] = this.model.value;
      this.providerName = this.provider.value as Provider;
      this.model.value = this.controllers[this.providerName] ?? defaults[this.providerName];
      this.applyProvider();
    });
    this.model.type = 'text';
    this.model.autocomplete = 'off';
    this.model.spellcheck = false;
    this.model.maxLength = 128;
    this.model.value = defaults.ollama;
    this.key.type = 'password';
    this.key.autocomplete = 'off';
    this.key.spellcheck = false;
    this.key.maxLength = 500;
    this.key.placeholder = 'sk-…';
    this.key.name = 'ephemeral-api-key';
    this.keyField = labeled('OpenAI API key',this.key);
    this.provider.setAttribute('aria-label','Provider');
    settings.append(labeled('Provider',this.provider),labeled('Model',this.model),this.keyField);
    mountDropdown(this.provider);
    this.applyProvider();

    this.output.rows=7;
    this.output.spellcheck = false;
    this.outputField = labeled('Draft response',this.output);
    this.outputField.hidden = true;
    this.copyResult = action('Copy draft',()=>void this.copy(this.output.value,'Draft copied.',this.output),'ai-subtle');
    this.copyResult.hidden = true;
    this.status.setAttribute('role','status');
    this.status.setAttribute('aria-live','polite');
    this.sendButton = action('Send request',()=>void this.send(),'ai-send');
    this.manualButton = action('Copy prompt instead',()=>void this.copyPrompt(),'ai-subtle');
    const footer = node('div',undefined,'ai-footer');
    footer.append(this.manualButton,this.copyResult,this.sendButton);
    host.append(heading,context,labeled('Task',this.task),presets,settings,this.privacy,this.status,this.outputField,footer);
    host.addEventListener('close',()=>this.afterClose());
    host.addEventListener('cancel',()=>this.afterClose());
  }

  open(note:Context|null):void {
    if (this.host.open) return;
    this.closed = false;
    this.note = note ? {title:note.title,body:note.body} : null;
    this.key.value = '';
    this.task.value = '';
    this.output.value = '';
    this.outputField.hidden = this.copyResult.hidden = true;
    this.status.textContent = this.note ? '' : 'Open a note before using the assistant.';
    this.noteSummary.textContent = this.note ? 'Selected note: ' + (this.note.title || 'Untitled') : 'No note selected';
    this.noteText.textContent = this.note ? (this.note.body || '(No body text)') : 'Only the selected note will be included.';
    this.sendButton.disabled = this.manualButton.disabled = !this.note;
    this.provider.disabled = this.model.disabled = false;
    syncDropdown(this.provider);
    (this.noteSummary.parentElement as HTMLDetailsElement).open = false;
    this.host.showModal();
    this.task.focus();
  }

  private applyProvider() {
    const cloud = this.providerName === 'openai';
    this.keyField.hidden = !cloud;
    if (!cloud) this.key.value = '';
    this.privacy.textContent = cloud
      ? 'Send shares the task, title, and body above with OpenAI. Uses your API key and may incur API charges. Threadboard does not save your key.'
      : 'Send sends only this note and task to Ollama on this Mac. Use an installed local model; disable cloud features in Ollama if you need to guarantee on-device inference.';
  }

  private afterClose() {
    this.closed = true;
    this.inProgress?.abort();
    this.inProgress = null;
    this.key.value = '';
    this.note = null;
    this.task.value = '';
    this.output.value = '';
    this.noteSummary.textContent = '';
    this.noteText.textContent = '';
    this.host.removeAttribute('aria-busy');
    this.sendButton.textContent = 'Send request';
  }

  private showDraft(text:string, title = 'Draft response') {
    this.outputField.firstChild!.nodeValue = title;
    this.output.value = text;
    this.outputField.hidden = this.copyResult.hidden = false;
  }

  private async copy(text:string, message:string, fallback:HTMLTextAreaElement) {
    try { await copyText(text); if (!this.closed) this.status.textContent = message; }
    catch {
      if (this.closed) return;
      fallback.focus();
      fallback.select();
      this.status.textContent = 'Clipboard access was denied. Copy the selected text manually.';
    }
  }

  private async copyPrompt() {
    if (!this.note) return;
    const instruction = this.task.value.trim() || 'Help me work with the following note.';
    const prompt = 'Task: ' + instruction + '\n\nNote title: ' + this.note.title + '\n\nNote body:\n' + this.note.body;
    try { await copyText(prompt); if (!this.closed) this.status.textContent = 'Prompt copied. No provider was called.'; }
    catch {
      if (this.closed) return;
      this.showDraft(prompt,'Prepared prompt');
      this.output.focus();
      this.output.select();
      this.status.textContent = 'Copy the selected text manually. No provider was called.';
    }
  }

  private async send() {
    if (!this.note || this.inProgress) return;
    const task = this.task.value.trim();
    const model = this.model.value.trim();
    const key = this.key.value.trim();
    if (!task) { this.status.textContent='Enter a task first.'; this.task.focus(); return; }
    if (!model) { this.status.textContent='Enter a model name.'; this.model.focus(); return; }
    if (this.note.body.length > 24000) { this.status.textContent='This note exceeds the 24,000-character send limit. Use Copy prompt instead.'; return; }
    if (this.providerName === 'openai' && !key) { this.status.textContent='Enter an OpenAI API key or copy the prompt instead.'; this.key.focus(); return; }
    const controller = new AbortController();
    this.inProgress = controller;
    this.sendButton.disabled = this.provider.disabled = this.model.disabled = true;
    syncDropdown(this.provider);
    this.key.value = '';
    this.host.setAttribute('aria-busy','true');
    this.sendButton.textContent = 'Sending…';
    this.status.textContent = 'Waiting for a response.';
    try {
      const payload = await askProvider({provider:this.providerName,model,task,note:this.note,...(this.providerName === 'openai' ? {apiKey:key} : {})},controller.signal);
      if (this.inProgress !== controller) return;
      if (typeof payload?.text === 'string') {
        this.showDraft(payload.text);
        this.status.textContent = 'Done. The note is unchanged.';
      } else {
        this.status.textContent = typeof payload?.error === 'string' ? payload.error : 'The AI endpoint is unavailable. Use Copy prompt instead.';
      }
    } catch {
      if (this.inProgress === controller) this.status.textContent = 'Could not reach the provider. Use Copy prompt instead.';
    } finally {
      if (this.inProgress === controller) {
        this.inProgress = null;
        this.host.removeAttribute('aria-busy');
        this.sendButton.textContent = 'Send request';
        this.sendButton.disabled = this.provider.disabled = this.model.disabled = false;
        syncDropdown(this.provider);
      }
    }
  }
}
