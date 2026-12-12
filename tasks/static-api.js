/* Статическая версия базы задач: те же API, но данные и поиск в браузере. */
(() => {
  'use strict';

  const originalFetch = window.fetch.bind(window);
  let ready = null;

  function jsonResponse(data, status = 200) {
    return new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  async function load() {
    if (ready) return ready;
    ready = (async () => {
      const response = await originalFetch('./data/tasks.json');
      if (!response.ok) throw new Error('Не удалось загрузить data/tasks.json');
      const parsed = await response.json();
      const tasks = parsed.tasks || [];
      const matcher = window.TaskMatcher.createMatcher(tasks);
      return { tasks, matcher };
    })();
    return ready;
  }

  function summary(task) {
    return {
      id: task.id,
      title: task.title,
      statement: task.statement,
      tags: task.tags || [],
      difficulty: task.difficulty || 'easy',
      example: task.examples?.[0] || null,
    };
  }

  window.fetch = async (input, init = {}) => {
    let url;
    try {
      url = new URL(typeof input === 'string' ? input : input.url, location.href);
    } catch {
      return originalFetch(input, init);
    }
    if (url.origin !== location.origin) return originalFetch(input, init);
    if (!url.pathname.startsWith('/api/')) return originalFetch(input, init);

    try {
      const { tasks, matcher } = await load();

      if (url.pathname === '/api/health') {
        return jsonResponse({ ok: true, name: 'cpp-task-db-static', version: '1.0.1', tasks: tasks.length, mode: 'database' });
      }
      if (url.pathname === '/api/catalog') {
        const tags = [...new Set(tasks.flatMap((task) => task.tags || []))].sort((a, b) => a.localeCompare(b, 'ru'));
        return jsonResponse({ count: tasks.length, tags, difficulties: ['easy', 'medium', 'hard'] });
      }
      if (url.pathname === '/api/tasks') {
        return jsonResponse({ tasks: tasks.map(summary) });
      }
      const match = url.pathname.match(/^\/api\/tasks\/([a-z0-9-]+)$/);
      if (match) {
        const task = tasks.find((item) => item.id === match[1]);
        if (!task) return jsonResponse({ error: 'Задача не найдена', code: 'NOT_FOUND' }, 404);
        return jsonResponse(task);
      }
      if (url.pathname === '/api/search') {
        let body = {};
        try { body = JSON.parse(init.body || '{}'); } catch { return jsonResponse({ error: 'Некорректный JSON' }, 400); }
        const query = String(body.query || '').trim();
        if (query.length < 2) return jsonResponse({ error: 'Введите хотя бы два символа', code: 'QUERY_TOO_SHORT' }, 400);
        const matches = matcher.search(query, 6);
        return jsonResponse({ query, matches, best: matches[0] || null });
      }
      return jsonResponse({ error: 'В статической базе такого API нет.', code: 'NOT_FOUND' }, 404);
    } catch (error) {
      return jsonResponse({ error: error.message || 'Ошибка базы задач', code: 'STATIC_DB_ERROR' }, 500);
    }
  };
})();
