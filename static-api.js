/* Статическая облачная версия: заменяет локальный Node API на Pollinations + Judge0. */
(() => {
  'use strict';
  window.__CLOUD_STATIC__ = true;

  const originalFetch = window.fetch.bind(window);
  const PROVIDER = {
    id: 'pollinations',
    label: 'Pollinations (бесплатно)',
    short: 'Pollinations',
    defaultModel: 'openai',
    suggestedModels: ['openai', 'openai-fast'],
    keyUrl: 'https://pollinations.ai/',
    free: true,
    keyless: true,
    requiresKey: false,
    available: true,
    hasServerKey: false,
    note: 'Публичный API без ключа; данные уходят в интернет',
  };

  const CONFIG = {
    version: '0.12.0-static',
    defaultProvider: 'pollinations',
    providers: [PROVIDER],
    demoEnabled: true,
    maxInputChars: 20000,
    requestTimeoutMs: 120000,
    builtin: {
      enabled: false,
      available: false,
      limits: { maxInputChars: 8000, timeoutMs: 180000, perClientDaily: 25, perClientHourly: 10, cooldownSec: 5 },
    },
    compile: {
      available: true,
      mode: 'remote',
      remote: true,
      native: false,
      compiler: 'GCC 9.2 (Judge0)',
      sandbox: 'Judge0 (внешний)',
      maxCodeChars: 50000,
      maxInputChars: 32000,
      runTimeoutMs: 3000,
    },
  };

  const SYSTEM_PROMPT = `Ты — опытный преподаватель программирования и спортивного программирования на C++.
Твоя задача — решить учебную задачу и понятно объяснить решение по-русски.

ФОРМАТ ОТВЕТА — строго такой, без вступлений и текста вокруг:

<<<CODE>>>
\`\`\`cpp
...полный код...
\`\`\`
<<<EXPLANATION>>>
...объяснение...
<<<END>>>

ПРАВИЛА ДЛЯ КОДА:
1. Это законченная программа на C++17: необходимые #include, функция int main, чтение данных из stdin и вывод в stdout.
2. Строго соблюдай формат ввода и вывода из условия. Не добавляй подсказки вроде «Введите число:».
3. Используй только стандартную библиотеку C++. Код должен компилироваться командой g++ -std=c++17 -O2.
4. Если просят функцию или класс, всё равно добавь int main с примером использования.
5. Комментарии — короткие, на русском и только по делу.

Не используй маркеры <<<CODE>>>, <<<EXPLANATION>>> и <<<END>>> внутри кода или объяснения.
Не пиши ничего до <<<CODE>>> и после <<<END>>>.`;

  const EXPLANATIONS = {
    brief: 'Объяснение — 2–3 коротких предложения. Только суть: идея, почему работает, сложность. Без списков.',
    detailed: 'Объяснение — 2–4 небольших абзаца или список с маркерами «—». Идея, почему работает, сложность по времени и памяти, крайние случаи.',
    lines: 'Объяснение — построчный/поблочный разбор кода. 5–12 пунктов с маркерами «—» и фрагментами кода в обратных кавычках. В конце — сложность.',
  };

  function normalizeLevel(value) {
    return ['brief', 'detailed', 'lines'].includes(value) ? value : 'detailed';
  }

  function buildMessages(problem, level) {
    const explanation = EXPLANATIONS[normalizeLevel(level)];
    return [
      { role: 'system', content: `${SYSTEM_PROMPT}\n\nПРАВИЛА ДЛЯ ОБЪЯСНЕНИЯ:\n${explanation}\n- Пиши простым русским языком.\n- В конце обязательно укажи сложность по времени и памяти.` },
      { role: 'user', content: `Реши эту учебную задачу по программированию на C++.\n\n<task>\n${problem}\n</task>` },
    ];
  }

  function stripFence(value) {
    let code = String(value ?? '').replace(/\r\n?/g, '\n').trim();
    const fenced = code.match(/```[ \t]*[A-Za-z0-9_+.-]*[ \t]*\n([\s\S]*?)```/);
    if (fenced) code = fenced[1];
    return code.replace(/^```[A-Za-z0-9_+.-]*[ \t]*\n?/, '').replace(/\n?```[ \t]*$/, '').trim();
  }

  function parseSolution(raw) {
    const text = String(raw ?? '').trim();
    let code = '';
    let explanation = '';
    const codeStart = text.indexOf('<<<CODE>>>');
    const expStart = text.indexOf('<<<EXPLANATION>>>');
    const end = text.indexOf('<<<END>>>');
    if (codeStart >= 0 && expStart > codeStart) {
      code = text.slice(codeStart + 11, expStart);
      explanation = end > expStart ? text.slice(expStart + 17, end) : text.slice(expStart + 17);
    } else if (expStart >= 0) {
      explanation = end > expStart ? text.slice(expStart + 17, end) : text.slice(expStart + 17);
    } else {
      code = text;
    }
    return { code: stripFence(code), explanation: explanation.trim() };
  }

  function jsonResponse(data, status = 200) {
    return new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  function errorResponse(status, message, code = 'STATIC_ERROR') {
    return jsonResponse({ error: message, code }, status);
  }

  async function handleSolve(body, options) {
    setBusy(true)
    if (body.provider === 'demo' || body.mode === 'demo') {
      return jsonResponse({
        code: '#include <iostream>\n\nint main() {\n    long long a, b;\n    if (std::cin >> a >> b) std::cout << a + b << \'\\n\';\n    return 0;\n}\n',
        explanation: 'Программа читает два числа и выводит их сумму. Это демонстрационный ответ онлайн-версии.',
        provider: { id: 'demo', label: 'Демо-режим', short: 'Демо' },
        model: 'подготовленный пример',
        mode: 'demo',
        elapsedMs: 1,
        explanationLevel: normalizeLevel(body.explanationLevel),
      });
    }

    const problem = String(body.problem || '').trim();
    if (problem.length < 3) return errorResponse(400, 'Условие задачи слишком короткое.', 'BAD_INPUT');
    const started = Date.now();
    let response;
    try {
      response = await originalFetch('https://text.pollinations.ai/openai/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'openai',
          messages: buildMessages(problem, body.explanationLevel),
          stream: false,
          max_tokens: 2000,
        }),
        signal: options.signal,
      });
    } catch (error) {
      if (error?.name === 'AbortError') return errorResponse(499, 'Запрос отменён.', 'CANCELED');
      return errorResponse(502, 'Не удалось связаться с бесплатным API. Проверьте интернет.', 'NETWORK');
    }
    const raw = await response.text();
    if (!response.ok) {
      const message = response.status === 429
        ? 'Бесплатный API временно ограничил запросы. Подождите немного.'
        : `Бесплатный API ответил HTTP ${response.status}.`;
      return errorResponse(response.status === 429 ? 429 : 502, message, 'UPSTREAM');
    }
    let data;
    try { data = JSON.parse(raw); } catch { return errorResponse(502, 'API вернул неожиданный ответ.', 'BAD_JSON'); }
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      return errorResponse(502, 'Модель вернула пустой ответ. Попробуйте ещё раз.', 'EMPTY');
    }
    const parsed = parseSolution(content);
    if (!parsed.code || !/int\s+main\s*\(/.test(parsed.code)) {
      return errorResponse(502, 'В ответе нет полной программы с int main. Попробуйте ещё раз.', 'BAD_SOLUTION');
    }
    return jsonResponse({
      code: parsed.code,
      explanation: parsed.explanation || 'Модель не приложила объяснение, но код можно проверить.',
      provider: { id: PROVIDER.id, label: PROVIDER.label, short: PROVIDER.short },
      model: 'openai',
      mode: 'ai',
      elapsedMs: Date.now() - started,
      explanationLevel: normalizeLevel(body.explanationLevel),
    });
  }

  function setBusy(value) {
    // Заглушка: интерфейс сам управляет состоянием.
    void value;
  }

  async function handleCompile(body, options) {
    const code = String(body.code || '');
    if (!code.trim()) return errorResponse(400, 'Нет кода для проверки.', 'NO_CODE');
    const started = Date.now();
    let created;
    try {
      created = await originalFetch('https://ce.judge0.com/submissions?base64_encoded=false&wait=false', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source_code: code,
          language_id: 54,
          stdin: String(body.input || ''),
          cpu_time_limit: 3,
          wall_time_limit: 15,
          memory_limit: 256000,
        }),
        signal: options.signal,
      });
    } catch {
      return errorResponse(502, 'Judge0 недоступен. Проверьте интернет.', 'COMPILER_UNAVAILABLE');
    }
    if (!created.ok) return errorResponse(502, `Judge0 ответил HTTP ${created.status}.`, 'COMPILER_ERROR');
    const job = await created.json().catch(() => null);
    if (!job?.token) return errorResponse(502, 'Judge0 не вернул идентификатор.', 'COMPILER_ERROR');
    let result = null;
    while (Date.now() - started < 30000) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      let response;
      try {
        response = await originalFetch(`https://ce.judge0.com/submissions/${encodeURIComponent(job.token)}?base64_encoded=false`, { signal: options.signal });
      } catch {
        return errorResponse(502, 'Judge0 прервал соединение.', 'COMPILER_ERROR');
      }
      if (!response.ok) return errorResponse(502, `Judge0 ответил HTTP ${response.status}.`, 'COMPILER_ERROR');
      result = await response.json().catch(() => null);
      const id = Number(result?.status?.id);
      if (Number.isFinite(id) && id > 2) break;
    }
    if (!result || Number(result?.status?.id) <= 2) return errorResponse(504, 'Judge0 не успел проверить код.', 'COMPILER_TIMEOUT');
    const statusId = Number(result.status.id);
    const statusText = String(result.status?.description || 'Judge0');
    const out = (value) => String(value || '');
    if (statusId === 6 || statusId === 14) {
      return jsonResponse({
        compiled: false,
        ran: false,
        stage: 'compile',
        compilerOutput: [out(result.compile_output), out(result.message), statusText].filter(Boolean).join('\n') || 'Ошибка компиляции.',
        exitCode: null,
        durationMs: Date.now() - started,
        sandbox: 'Judge0 (внешний)',
      });
    }
    const timedOut = statusId === 5;
    const runMs = Number(result.time) > 0 ? Math.round(Number(result.time) * 1000) : Date.now() - started;
    return jsonResponse({
      compiled: true,
      compilerOutput: out(result.compile_output),
      compilerDurationMs: Math.max(0, Date.now() - started - runMs),
      sandbox: 'Judge0 (внешний)',
      ran: body.run !== false,
      stage: body.run === false ? 'compile' : 'run',
      run: body.run === false ? undefined : {
        stdout: out(result.stdout),
        stderr: out(result.stderr),
        exitCode: statusId === 3 ? 0 : 1,
        signal: null,
        timedOut,
        truncated: false,
        durationMs: runMs,
        status: statusText,
      },
    });
  }

  window.fetch = async (input, init = {}) => {
    let url;
    try { url = new URL(typeof input === 'string' ? input : input.url, location.href); } catch { return originalFetch(input, init); }
    if (url.origin !== location.origin) return originalFetch(input, init);
    if (url.pathname === '/api/config') return jsonResponse(CONFIG);
    if (url.pathname === '/api/solve') {
      let body = {};
      try { body = JSON.parse(init.body || '{}'); } catch { return errorResponse(400, 'Некорректный JSON.', 'BAD_JSON'); }
      return handleSolve(body, init);
    }
    if (url.pathname === '/api/compile') {
      let body = {};
      try { body = JSON.parse(init.body || '{}'); } catch { return errorResponse(400, 'Некорректный JSON.', 'BAD_JSON'); }
      return handleCompile(body, init);
    }
    if (url.pathname === '/api/health') return jsonResponse({ ok: true, name: 'cpp-solver-static', version: CONFIG.version });
    if (url.pathname.startsWith('/api/')) return errorResponse(404, 'В статической версии такого API нет.', 'NOT_FOUND');
    return originalFetch(input, init);
  };
})();
