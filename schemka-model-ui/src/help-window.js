const api = window.arkitaHelp;
const $ = id => document.getElementById(id);
const nav = $('help-window-nav'), heading = $('help-window-heading'), content = $('help-window-content'), tutorial = $('help-window-tutorial'), status = $('help-window-status');
let current = null;
function progress() {
  try { const value = JSON.parse(window.localStorage.getItem('arkita.tutorial.v1')); return Array.isArray(value) ? value.filter(index => Number.isInteger(index) && index >= 0 && index < 6) : []; }
  catch { return []; }
}
function renderTutorial(steps) {
  tutorial.replaceChildren();
  const title = document.createElement('h3'); title.textContent = 'Первая архитектурная модель'; tutorial.append(title);
  const note = document.createElement('p'); note.textContent = 'Выполняйте шаги в редакторе и отмечайте завершённые. Открытие справки и отметки не изменяют модель.'; tutorial.append(note);
  const list = document.createElement('ol'), checked = progress();
  steps.forEach((step, index) => {
    const item = document.createElement('li'), label = document.createElement('label'), input = document.createElement('input');
    input.type = 'checkbox'; input.checked = checked.includes(index);
    input.addEventListener('change', () => {
      const next = [...tutorial.querySelectorAll('input[type="checkbox"]')].flatMap((control, n) => control.checked ? [n] : []);
      try { window.localStorage.setItem('arkita.tutorial.v1', JSON.stringify(next)); } catch { status.textContent = 'Отметки учебных шагов сохраняются только в этом окне.'; }
    });
    label.append(input, ' ', step.title);
    const description = document.createElement('p'); description.textContent = step.text;
    const action = document.createElement('button'); action.type = 'button'; action.textContent = 'Перейти к команде';
    action.addEventListener('click', () => {
      api.action(current.nonce, step.target).then(result => {
        if (result?.status !== 'ok') status.textContent = 'Не удалось перейти к команде в основном окне.';
      }).catch(() => { status.textContent = 'Не удалось перейти к команде в основном окне.'; });
    });
    item.append(label, description, action); list.append(item);
  });
  tutorial.append(list);
  const reset = document.createElement('button'); reset.type = 'button'; reset.textContent = 'Сбросить отметки';
  reset.addEventListener('click', () => {
    tutorial.querySelectorAll('input[type="checkbox"]').forEach(input => { input.checked = false; });
    try { window.localStorage.setItem('arkita.tutorial.v1', '[]'); } catch { status.textContent = 'Отметки учебных шагов сохраняются только в этом окне.'; }
  });
  tutorial.append(reset);
}
function select(id, notify = true) {
  const topic = current?.topics.find(item => item.id === id) || current?.topics[0];
  if (!topic) return;
  for (const button of nav.querySelectorAll('button')) button.setAttribute('aria-current', String(button.dataset.helpTopic === topic.id));
  heading.textContent = topic.title; content.textContent = topic.id === 'tutorial' ? '' : topic.text;
  content.hidden = topic.id === 'tutorial'; tutorial.hidden = topic.id !== 'tutorial';
  if (topic.id === 'tutorial') renderTutorial(current.tutorial);
  status.textContent = '';
  if (notify) api.select(current.nonce, topic.id).catch(() => {});
}
function render(state) {
  const focused = nav.contains(document.activeElement) ? document.activeElement.dataset.helpTopic : null;
  current = state; document.documentElement.dataset.theme = state.theme; nav.replaceChildren();
  for (const topic of state.topics) {
    const button = document.createElement('button'); button.type = 'button'; button.dataset.helpTopic = topic.id; button.textContent = topic.title;
    button.addEventListener('click', () => select(topic.id)); nav.append(button);
  }
  select(state.topic, false);
  if (focused) [...nav.querySelectorAll('button')].find(button => button.dataset.helpTopic === focused)?.focus();
  api.displayed(state.nonce, state.topic).then(result => {
    if (result?.status !== 'ok') status.textContent = 'Это окно справки не подтвердило показ раздела.';
  }).catch(() => { status.textContent = 'Это окно справки не подтвердило показ раздела.'; });
}
api.onState(render);
api.ready().catch(() => { status.textContent = 'Не удалось получить содержание справки.'; });
$('help-window-close').addEventListener('click', () => { api.close().catch(() => {}); });
document.addEventListener('keydown', event => { if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); api.close().catch(() => {}); } });
window.addEventListener('storage', event => { if (event.key === 'arkita.tutorial.v1' && current?.topic === 'tutorial') select('tutorial', false); });
