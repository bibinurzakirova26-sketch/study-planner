// ===================== Хранилище =====================
const USERS_KEY = "study-planner-users";
const SESSION_KEY = "study-planner-session";

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}

function writeJSON(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

const $ = function (id) { return document.getElementById(id); };

// ===================== Состояние =====================
let currentUser = null;      // { name, email, hash }
let tasks = [];              // задачи с дедлайнами
let blocks = [];             // события расписания
let mode = "register";       // "register" или "login"
let view = "schedule";       // schedule, tasks, review
let selectedDate = "";       // выбранный день
let weekStart = "";          // понедельник показанной недели
let miniYear = 0;
let miniMonth = 0;

// сетка расписания: с 07:00 до 22:00
const HOUR_START = 7;
const HOUR_END = 22;
const HOUR_PX = 52;

const VIEW_TITLES = {
  schedule: "Моё расписание",
  tasks: "Мои задачи",
  review: "Повторение"
};

// ===================== Регистрация и вход =====================
async function hashPassword(password) {
  // Пароль не хранится открытым текстом. Это учебная защита:
  // настоящий сайт должен проверять пароли на сервере.
  if (window.crypto && crypto.subtle) {
    const bytes = new TextEncoder().encode(password);
    const buf = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(buf))
      .map(function (b) { return b.toString(16).padStart(2, "0"); })
      .join("");
  }
  let h = 5381;
  for (let i = 0; i < password.length; i++) {
    h = ((h << 5) + h + password.charCodeAt(i)) >>> 0;
  }
  return String(h);
}

function setMode(newMode) {
  mode = newMode;
  const isRegister = mode === "register";
  $("tab-register").classList.toggle("active", isRegister);
  $("tab-login").classList.toggle("active", !isRegister);
  $("name-label").classList.toggle("hidden", !isRegister);
  $("auth-btn").textContent = isRegister ? "Создать аккаунт" : "Войти";
  $("auth-error").textContent = "";
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function handleAuth() {
  const authError = $("auth-error");
  const email = $("reg-email").value.trim().toLowerCase();
  const password = $("reg-password").value;
  const users = readJSON(USERS_KEY, {});

  if (!isValidEmail(email)) {
    authError.textContent = "Введите корректный email.";
    return;
  }
  if (password.length < 6) {
    authError.textContent = "Пароль должен быть не короче 6 символов.";
    return;
  }

  const hash = await hashPassword(password);

  if (mode === "register") {
    const name = $("reg-name").value.trim();
    if (name === "") {
      authError.textContent = "Введите имя.";
      return;
    }
    if (users[email]) {
      authError.textContent = "Аккаунт с таким email уже есть. Перейдите на вкладку «Вход».";
      return;
    }
    users[email] = { name: name, email: email, hash: hash };
    writeJSON(USERS_KEY, users);
    startSession(users[email]);
  } else {
    const user = users[email];
    if (!user || user.hash !== hash) {
      authError.textContent = "Неверный email или пароль.";
      return;
    }
    startSession(user);
  }
}

function startSession(user) {
  currentUser = user;
  localStorage.setItem(SESSION_KEY, user.email);
  $("reg-password").value = "";
  $("auth-error").textContent = "";
  loadUserData();
  showApp();
}

function logout() {
  localStorage.removeItem(SESSION_KEY);
  currentUser = null;
  tasks = [];
  blocks = [];
  $("app-screen").classList.add("hidden");
  $("auth-screen").classList.remove("hidden");
  setMode("login");
}

function showApp() {
  $("auth-screen").classList.add("hidden");
  $("app-screen").classList.remove("hidden");
  $("user-name").textContent = currentUser.name;
  renderAvatar();
  setView("schedule");
}

// у каждого студента свои данные
function tasksKey() { return "study-planner-tasks-" + currentUser.email; }
function blocksKey() { return "study-planner-blocks-" + currentUser.email; }
function saveTasks() { writeJSON(tasksKey(), tasks); }
function saveBlocks() { writeJSON(blocksKey(), blocks); }
function avatarKey() { return "study-planner-avatar-" + currentUser.email; }

function loadUserData() {
  tasks = readJSON(tasksKey(), []);
  blocks = readJSON(blocksKey(), []);
  selectedDate = todayString();
  weekStart = mondayOf(selectedDate);
  const now = new Date();
  miniYear = now.getFullYear();
  miniMonth = now.getMonth();
}

// ===================== Даты =====================
function toDateString(d) {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return d.getFullYear() + "-" + m + "-" + day;
}

function parseDate(str) {
  const p = str.split("-");
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
}

function todayString() { return toDateString(new Date()); }

function addDays(dateStr, n) {
  const d = parseDate(dateStr);
  d.setDate(d.getDate() + n);
  return toDateString(d);
}

function mondayOf(dateStr) {
  const d = parseDate(dateStr);
  const offset = (d.getDay() + 6) % 7;
  return addDays(dateStr, -offset);
}

function daysUntil(dateStr) {
  const a = parseDate(todayString());
  const b = parseDate(dateStr);
  return Math.round((b - a) / 86400000);
}

function isOverdue(task) {
  return !task.done && daysUntil(task.deadline) < 0;
}

function toMinutes(time) {
  const p = time.split(":");
  return Number(p[0]) * 60 + Number(p[1]);
}

function formatDuration(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return m + " мин";
  if (m === 0) return h + " ч";
  return h + " ч " + m + " мин";
}

// ===================== Цвета предметов =====================
const PALETTE = [
  { bg: "#fdebe3", dot: "#f26b3a" },
  { bg: "#ece9fb", dot: "#7c6ce0" },
  { bg: "#e3f6ea", dot: "#2fb36b" },
  { bg: "#fff6d6", dot: "#d9a800" },
  { bg: "#e1f1fb", dot: "#2b9bd6" },
  { bg: "#fce3e8", dot: "#e5484d" }
];

function colorFor(subject) {
  const s = (subject || "Общее").toLowerCase();
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

// ===================== Ссылки для повторения =====================
function parseLink(text) {
  // Принимаем только http и https, чтобы нельзя было вставить javascript:
  try {
    const url = new URL(text);
    if (url.protocol === "http:" || url.protocol === "https:") return url;
  } catch (e) {}
  return null;
}

function linkKind(urlString) {
  const url = parseLink(urlString);
  if (!url) return "";
  const host = url.hostname;
  if (host.includes("youtube.com") || host.includes("youtu.be") || host.includes("vimeo.com")) {
    return "Видео";
  }
  return "Сайт";
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

// ===================== Переключение разделов =====================
function setView(name) {
  view = name;
  ["schedule", "tasks", "review"].forEach(function (v) {
    $("view-" + v).classList.toggle("hidden", v !== name);
  });
  document.querySelectorAll(".nav-item").forEach(function (btn) {
    btn.classList.toggle("active", btn.dataset.view === name);
  });
  $("view-title").textContent = VIEW_TITLES[name];
  render();
}

function render() {
  renderProgress();
  renderWeek();
  renderMini();
  renderCategories();
  renderDayTasks();
  renderTasks();
  renderReview();
}

function renderProgress() {
  const total = tasks.length;
  const done = tasks.filter(function (t) { return t.done; }).length;
  if (total === 0) {
    $("progress-text").textContent = "Задач пока нет";
    $("progress-fill").style.width = "0";
  } else {
    $("progress-text").textContent = "Выполнено " + done + " из " + total;
    $("progress-fill").style.width = Math.round((done / total) * 100) + "%";
  }
}

// ===================== Неделя =====================
const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

function renderWeek() {
  const grid = $("week-grid");
  grid.innerHTML = "";
  grid.style.setProperty("--hour", HOUR_PX + "px");

  const days = [];
  for (let i = 0; i < 7; i++) days.push(addDays(weekStart, i));
  const today = todayString();

  // заголовок недели
  const first = parseDate(days[0]);
  const last = parseDate(days[6]);
  $("week-title").textContent =
    first.toLocaleDateString("ru-RU", { day: "numeric", month: "long" }) + " – " +
    last.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });

  // сумма учёбы за выбранный день
  const dayBlocks = blocks.filter(function (b) { return b.date === selectedDate; });
  let total = 0;
  dayBlocks.forEach(function (b) { total += toMinutes(b.end) - toMinutes(b.start); });
  $("day-total").textContent = total > 0
    ? "Запланировано на выбранный день: " + formatDuration(total)
    : "Выберите день и добавьте событие";

  // строка с днями недели
  const head = document.createElement("div");
  head.className = "wk-row wk-head";
  head.appendChild(document.createElement("div"));
  days.forEach(function (dateStr, i) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "wk-day" + (dateStr === selectedDate ? " selected" : "") + (dateStr === today ? " today" : "");
    btn.dataset.date = dateStr;
    btn.innerHTML = "<span>" + WEEKDAYS[i] + "</span><b>" + parseDate(dateStr).getDate() + "</b>";
    head.appendChild(btn);
  });
  grid.appendChild(head);

  // строка с дедлайнами
  const dl = document.createElement("div");
  dl.className = "wk-row wk-deadlines";
  const corner = document.createElement("div");
  corner.className = "corner";
  corner.textContent = "Дедлайны";
  dl.appendChild(corner);
  days.forEach(function (dateStr) {
    const cell = document.createElement("div");
    const n = tasks.filter(function (t) { return t.deadline === dateStr && !t.done; }).length;
    if (n > 0) {
      const pill = document.createElement("span");
      pill.className = "pill";
      pill.textContent = n === 1 ? "1 дедлайн" : n + " дедл.";
      cell.appendChild(pill);
    }
    dl.appendChild(cell);
  });
  grid.appendChild(dl);

  // тело: время и колонки дней
  const bodyHeight = (HOUR_END - HOUR_START) * HOUR_PX;
  const body = document.createElement("div");
  body.className = "wk-row wk-body";

  const times = document.createElement("div");
  times.className = "wk-times";
  times.style.height = bodyHeight + "px";
  for (let h = HOUR_START; h <= HOUR_END; h++) {
    const label = document.createElement("span");
    label.className = "wk-time";
    label.style.top = (h - HOUR_START) * HOUR_PX + "px";
    label.textContent = String(h).padStart(2, "0") + ":00";
    times.appendChild(label);
  }
  body.appendChild(times);

  days.forEach(function (dateStr) {
    const col = document.createElement("div");
    col.className = "wk-col" + (dateStr === selectedDate ? " selected" : "");
    col.style.height = bodyHeight + "px";

    blocks
      .filter(function (b) { return b.date === dateStr; })
      .forEach(function (b) { col.appendChild(buildEvent(b)); });

    if (dateStr === today) {
      const now = new Date();
      const nowMin = now.getHours() * 60 + now.getMinutes();
      if (nowMin >= HOUR_START * 60 && nowMin <= HOUR_END * 60) {
        const line = document.createElement("div");
        line.className = "now-line";
        line.style.top = ((nowMin - HOUR_START * 60) * HOUR_PX / 60) + "px";
        col.appendChild(line);
      }
    }
    body.appendChild(col);
  });
  grid.appendChild(body);
}

function buildEvent(b) {
  const startMin = toMinutes(b.start);
  const endMin = toMinutes(b.end);
  const height = Math.max(24, (endMin - startMin) * HOUR_PX / 60 - 2);
  const c = colorFor(b.subject);

  const el = document.createElement("div");
  el.className = "event" + (height < 52 ? " short" : "");
  el.style.top = ((startMin - HOUR_START * 60) * HOUR_PX / 60) + "px";
  el.style.height = height + "px";
  el.style.background = c.bg;
  el.style.setProperty("--dot", c.dot);
  el.innerHTML =
    '<div class="ev-cat"><i></i><span>' + escapeHtml(b.subject || "Общее") + "</span></div>" +
    '<div class="ev-title">' + escapeHtml(b.title) + "</div>" +
    '<div class="ev-time">' + b.start + "–" + b.end + "</div>";

  const del = document.createElement("button");
  del.type = "button";
  del.className = "ev-del";
  del.textContent = "×";
  del.setAttribute("aria-label", "Удалить событие " + b.title);
  del.addEventListener("click", function () {
    blocks = blocks.filter(function (x) { return x.id !== b.id; });
    saveBlocks();
    render();
  });
  el.appendChild(del);
  return el;
}

// ===================== Мини-календарь =====================
const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль",
                "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];

function renderMini() {
  const grid = $("mini-grid");
  $("mini-title").textContent = MONTHS[miniMonth] + " " + miniYear;
  grid.innerHTML = "";

  WEEKDAYS.forEach(function (name) {
    const h = document.createElement("div");
    h.className = "mini-dow";
    h.textContent = name;
    grid.appendChild(h);
  });

  const offset = (new Date(miniYear, miniMonth, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(miniYear, miniMonth + 1, 0).getDate();
  for (let i = 0; i < offset; i++) grid.appendChild(document.createElement("div"));

  const today = todayString();
  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = toDateString(new Date(miniYear, miniMonth, day));
    const hasItem =
      tasks.some(function (t) { return t.deadline === dateStr && !t.done; }) ||
      blocks.some(function (b) { return b.date === dateStr; });

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mini-day" +
      (dateStr === today ? " today" : "") +
      (dateStr === selectedDate ? " selected" : "") +
      (hasItem ? " has-item" : "");
    btn.dataset.date = dateStr;
    btn.textContent = day;
    grid.appendChild(btn);
  }
}

function selectDate(dateStr) {
  selectedDate = dateStr;
  weekStart = mondayOf(dateStr);
  const d = parseDate(dateStr);
  miniYear = d.getFullYear();
  miniMonth = d.getMonth();
  // удобство: дедлайн новой задачи берётся из выбранного дня
  if (dateStr >= todayString()) $("deadline").value = dateStr;
  render();
}

function changeMonth(delta) {
  miniMonth += delta;
  if (miniMonth < 0) { miniMonth = 11; miniYear--; }
  if (miniMonth > 11) { miniMonth = 0; miniYear++; }
  renderMini();
}

// ===================== Предметы и дедлайны дня =====================
function renderCategories() {
  const counts = {};
  tasks.forEach(function (t) {
    const s = t.subject || "Общее";
    counts[s] = (counts[s] || 0) + 1;
  });
  blocks.forEach(function (b) {
    const s = b.subject || "Общее";
    counts[s] = (counts[s] || 0) + 1;
  });

  const names = Object.keys(counts).sort();
  const list = $("category-list");
  list.innerHTML = "";
  names.forEach(function (name) {
    const li = document.createElement("li");
    li.innerHTML = '<span class="cat-dot" style="background:' + colorFor(name).dot + '"></span>' +
      '<span class="cat-name">' + escapeHtml(name) + "</span>" +
      '<span class="cat-count">' + counts[name] + "</span>";
    list.appendChild(li);
  });
  $("category-empty").style.display = names.length === 0 ? "block" : "none";
}

function renderDayTasks() {
  const list = $("day-tasks");
  const date = parseDate(selectedDate);
  $("day-tasks-title").textContent = "Дедлайны: " +
    date.toLocaleDateString("ru-RU", { day: "numeric", month: "long" });

  const dayTasks = tasks.filter(function (t) { return t.deadline === selectedDate; });
  list.innerHTML = "";
  dayTasks.forEach(function (t) {
    const li = document.createElement("li");
    li.className = t.done ? "done" : "";
    li.innerHTML = '<input type="checkbox" ' + (t.done ? "checked" : "") + ' aria-label="Выполнено">' +
      "<span>" + escapeHtml(t.title) + "</span>";
    li.querySelector("input").addEventListener("change", function () {
      t.done = !t.done;
      saveTasks();
      render();
    });
    list.appendChild(li);
  });
  $("day-tasks-empty").style.display = dayTasks.length === 0 ? "block" : "none";
}

// ===================== Добавление события =====================
const dialog = $("event-dialog");

function openDialog() {
  $("block-error").textContent = "";
  $("block-date").value = selectedDate;
  if (dialog.showModal) dialog.showModal();
  else dialog.setAttribute("open", "");
  $("block-title").focus();
}

function closeDialog() {
  if (dialog.close) dialog.close();
  else dialog.removeAttribute("open");
}

function findClash(date, start, end) {
  return blocks.find(function (b) {
    return b.date === date && start < b.end && end > b.start;
  });
}

function addBlock() {
  const err = $("block-error");
  const title = $("block-title").value.trim();
  const subject = $("block-subject").value.trim() || "Общее";
  const date = $("block-date").value;
  const start = $("block-start").value;
  const end = $("block-end").value;

  if (title === "") { err.textContent = "Введите, чем будете заниматься."; return; }
  if (date === "") { err.textContent = "Выберите дату."; return; }
  if (start === "" || end === "") { err.textContent = "Укажите время начала и конца."; return; }
  if (end <= start) { err.textContent = "Время окончания должно быть позже начала."; return; }
  if (toMinutes(start) < HOUR_START * 60 || toMinutes(end) > HOUR_END * 60) {
    err.textContent = "Планировать можно с 07:00 до 22:00.";
    return;
  }
  if (date < todayString()) { err.textContent = "Нельзя планировать на прошедший день."; return; }
  const clash = findClash(date, start, end);
  if (clash) {
    err.textContent = "Время пересекается с «" + clash.title + "» (" + clash.start + "–" + clash.end + ").";
    return;
  }

  err.textContent = "";
  blocks.push({ id: Date.now(), date: date, start: start, end: end, title: title, subject: subject });
  saveBlocks();
  $("block-title").value = "";
  $("block-subject").value = "";
  closeDialog();
  selectDate(date);
}

// ===================== Задачи =====================
function addTask() {
  const err = $("error");
  const title = $("title").value.trim();
  const deadline = $("deadline").value;
  const link = $("link").value.trim();

  if (title === "") { err.textContent = "Введите название задачи."; return; }
  if (deadline === "") { err.textContent = "Выберите дату дедлайна."; return; }
  if (deadline < todayString()) { err.textContent = "Дедлайн не может быть в прошлом."; return; }
  if (link !== "" && !parseLink(link)) {
    err.textContent = "Ссылка должна начинаться с http:// или https://";
    return;
  }

  err.textContent = "";
  tasks.push({
    id: Date.now(),
    title: title,
    subject: $("subject").value.trim(),
    deadline: deadline,
    priority: Number($("priority").value),
    link: link,
    done: false
  });
  saveTasks();

  $("title").value = "";
  $("subject").value = "";
  $("deadline").value = "";
  $("link").value = "";
  render();
}

// Примеры: быстро заполняют сайт, удобно для проверки и защиты
function addSamples() {
  const taskSamples = [
    { title: "Сдать лабораторную по Python", subject: "INF 106", days: -1, priority: 1, link: "" },
    { title: "Повторить сортировку (видео)", subject: "INF 106", days: 2, priority: 1,
      link: "https://www.youtube.com/results?search_query=sorting+algorithms+explained" },
    { title: "Повторить HTML и CSS", subject: "Web", days: 4, priority: 2,
      link: "https://developer.mozilla.org/ru/docs/Learn_web_development" },
    { title: "Подготовиться к тесту по сетям", subject: "Networks", days: 6, priority: 2,
      link: "https://www.youtube.com/results?search_query=computer+networks+basics" },
    { title: "Подготовить слайды для защиты", subject: "INF 106", days: 10, priority: 3, link: "" }
  ];
  taskSamples.forEach(function (s, i) {
    tasks.push({
      id: Date.now() + i,
      title: s.title,
      subject: s.subject,
      deadline: addDays(todayString(), s.days),
      priority: s.priority,
      link: s.link,
      done: false
    });
  });
  saveTasks();

  // события раскладываются по текущей неделе, начиная с понедельника
  const monday = mondayOf(todayString());
  const blockSamples = [
    { d: 0, s: "09:00", e: "10:30", title: "Повторить сортировку", subject: "INF 106" },
    { d: 1, s: "10:00", e: "12:00", title: "Вёрстка календаря", subject: "Web" },
    { d: 1, s: "15:00", e: "16:00", title: "Читать статью для проекта", subject: "Research" },
    { d: 2, s: "13:00", e: "14:30", title: "Подготовка к тесту по сетям", subject: "Networks" },
    { d: 3, s: "16:00", e: "18:00", title: "Слайды для защиты", subject: "INF 106" },
    { d: 4, s: "11:00", e: "12:00", title: "Практика JavaScript", subject: "Web" },
    { d: 5, s: "10:00", e: "11:30", title: "Тестирование сайта", subject: "Web" }
  ];
  blockSamples.forEach(function (s, i) {
    const date = addDays(monday, s.d);
    if (findClash(date, s.s, s.e)) return;
    blocks.push({ id: Date.now() + 100 + i, date: date, start: s.s, end: s.e, title: s.title, subject: s.subject });
  });
  saveBlocks();
  render();
}

function deadlineLabel(task) {
  const n = daysUntil(task.deadline);
  if (task.done) return task.deadline;
  if (n < 0) return '<span class="late">Просрочено: ' + task.deadline + "</span>";
  if (n === 0) return '<span class="soon">Сегодня</span>';
  if (n === 1) return '<span class="soon">Завтра</span>';
  return task.deadline + " (через " + n + " дн.)";
}

function reviewLink(task) {
  const url = task.link ? parseLink(task.link) : null;
  if (!url) return null;
  const a = document.createElement("a");
  a.href = url.href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}

function renderTasks() {
  const filter = $("filter").value;
  const visible = tasks.filter(function (t) {
    if (filter === "active") return !t.done;
    if (filter === "done") return t.done;
    if (filter === "overdue") return isOverdue(t);
    return true;
  });
  visible.sort(function (a, b) {
    if (a.deadline !== b.deadline) return a.deadline < b.deadline ? -1 : 1;
    return a.priority - b.priority;
  });

  const list = $("task-list");
  list.innerHTML = "";
  visible.forEach(function (t) {
    const li = document.createElement("li");
    li.className = "task p" + t.priority + (t.done ? " done" : "");
    li.innerHTML =
      '<input type="checkbox" ' + (t.done ? "checked" : "") + ' aria-label="Выполнено">' +
      "<div>" +
      '<div class="name">' + escapeHtml(t.title) + "</div>" +
      '<div class="meta">' + (t.subject ? escapeHtml(t.subject) + " · " : "") + deadlineLabel(t) + "</div>" +
      "</div>" +
      '<div class="actions"></div>';

    const actions = li.querySelector(".actions");
    const a = reviewLink(t);
    if (a) {
      a.className = "review-link";
      a.textContent = "Повторить: " + linkKind(t.link);
      actions.appendChild(a);
    }

    const del = document.createElement("button");
    del.className = "del";
    del.type = "button";
    del.textContent = "Удалить";
    del.addEventListener("click", function () {
      tasks = tasks.filter(function (x) { return x.id !== t.id; });
      saveTasks();
      render();
    });
    actions.appendChild(del);

    li.querySelector("input").addEventListener("change", function () {
      t.done = !t.done;
      saveTasks();
      render();
    });
    list.appendChild(li);
  });
  $("empty").style.display = visible.length === 0 ? "block" : "none";
}

// ===================== Повторение =====================
function renderReview() {
  const withLinks = tasks
    .filter(function (t) { return t.link && parseLink(t.link); })
    .sort(function (a, b) { return a.deadline < b.deadline ? -1 : 1; });

  const grid = $("review-grid");
  grid.innerHTML = "";
  withLinks.forEach(function (t) {
    const kind = linkKind(t.link);
    const card = document.createElement("div");
    card.className = "review-card" + (t.done ? " done" : "");
    card.innerHTML =
      '<span class="kind ' + (kind === "Видео" ? "video" : "site") + '">' + kind + "</span>" +
      '<div class="r-title">' + escapeHtml(t.title) + "</div>" +
      '<div class="r-meta">' + (t.subject ? escapeHtml(t.subject) + " · " : "") + "дедлайн " + t.deadline + "</div>";
    const a = reviewLink(t);
    a.className = "review-link";
    a.textContent = "Открыть";
    card.appendChild(a);
    grid.appendChild(card);
  });
  $("review-empty").style.display = withLinks.length === 0 ? "block" : "none";
}

// ===================== Фото профиля =====================
function renderAvatar() {
  const el = $("avatar");
  const photo = localStorage.getItem(avatarKey());
  if (photo) {
    el.style.backgroundImage = "url(" + photo + ")";
    el.textContent = "";
  } else {
    el.style.backgroundImage = "none";
    el.textContent = currentUser.name.trim().charAt(0).toUpperCase();
  }
}

function setAvatarFromFile(file) {
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    alert("Выберите файл-картинку (jpg, png).");
    return;
  }
  const reader = new FileReader();
  reader.onload = function () {
    const img = new Image();
    img.onload = function () {
      // обрезаем до квадрата и уменьшаем, чтобы не забивать память браузера
      const size = 160;
      const side = Math.min(img.width, img.height);
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      canvas.getContext("2d").drawImage(
        img,
        (img.width - side) / 2, (img.height - side) / 2, side, side,
        0, 0, size, size
      );
      try {
        localStorage.setItem(avatarKey(), canvas.toDataURL("image/jpeg", 0.85));
      } catch (e) {
        alert("Не удалось сохранить фото.");
        return;
      }
      renderAvatar();
    };
    img.onerror = function () { alert("Не удалось открыть эту картинку."); };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}

// ===================== Подключение кнопок =====================
$("tab-register").addEventListener("click", function () { setMode("register"); });
$("tab-login").addEventListener("click", function () { setMode("login"); });
$("auth-btn").addEventListener("click", handleAuth);
$("logout-btn").addEventListener("click", logout);
$("avatar").addEventListener("click", function () { $("avatar-input").click(); });
$("avatar-input").addEventListener("change", function (e) {
  setAvatarFromFile(e.target.files[0]);
  e.target.value = "";
});

document.querySelectorAll(".nav-item").forEach(function (btn) {
  btn.addEventListener("click", function () { setView(btn.dataset.view); });
});

$("week-grid").addEventListener("click", function (e) {
  const btn = e.target.closest(".wk-day");
  if (btn) selectDate(btn.dataset.date);
});
$("mini-grid").addEventListener("click", function (e) {
  const btn = e.target.closest(".mini-day");
  if (btn) selectDate(btn.dataset.date);
});
$("prev-week").addEventListener("click", function () { selectDate(addDays(selectedDate, -7)); });
$("next-week").addEventListener("click", function () { selectDate(addDays(selectedDate, 7)); });
$("prev-month").addEventListener("click", function () { changeMonth(-1); });
$("next-month").addEventListener("click", function () { changeMonth(1); });
$("today-btn").addEventListener("click", function () { selectDate(todayString()); });

$("open-event").addEventListener("click", openDialog);
$("block-cancel").addEventListener("click", closeDialog);
$("block-add").addEventListener("click", addBlock);

$("add-btn").addEventListener("click", addTask);
$("sample-btn").addEventListener("click", addSamples);
$("sample-btn-2").addEventListener("click", addSamples);
$("filter").addEventListener("change", renderTasks);

// ===================== Запуск =====================
(function init() {
  const email = localStorage.getItem(SESSION_KEY);
  const users = readJSON(USERS_KEY, {});
  if (email && users[email]) {
    currentUser = users[email];
    loadUserData();
    showApp();
  } else {
    $("auth-screen").classList.remove("hidden");
    setMode("register");
  }
})();
