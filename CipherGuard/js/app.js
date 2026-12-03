(function () {
  'use strict';

  const THEME_KEY = 'passwordSecurityAppTheme';
  const VALIDATION_ERROR =
    'Позволени са само английски букви (A-Z, a-z), цифри и стандартни специални символи (без кирилица и интервали).';
  const SEC_PER_YEAR = 365.25 * 86400;
  const ONE_TRILLION_YEARS_SEC = 1e12 * SEC_PER_YEAR;
  const LOG2_MAX_SEC = Math.log2(ONE_TRILLION_YEARS_SEC);

  const CHECK_RULES = [
    { key: 'minLength', pool: 0, test: (p) => p.length >= 12 },
    { key: 'hasLower', pool: 26, test: (p) => /[a-z]/.test(p) },
    { key: 'hasUpper', pool: 26, test: (p) => /[A-Z]/.test(p) },
    { key: 'hasDigit', pool: 10, test: (p) => /[0-9]/.test(p) },
    { key: 'hasSpecial', pool: 32, test: (p) => /[!@#$%^&*()_+\-=[\]{}|;:'",.<>?/\\`~]/.test(p) }
  ];

  const GENERATOR_GROUPS = [
    { id: 'opt-uppercase', optKey: 'includeUppercase', chars: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' },
    { id: 'opt-lowercase', optKey: 'includeLowercase', chars: 'abcdefghijklmnopqrstuvwxyz' },
    { id: 'opt-digits', optKey: 'includeDigits', chars: '0123456789' },
    { id: 'opt-special', optKey: 'includeSpecial', chars: '!@#$%^&*()_+-=[]{}|;:,.<>?' }
  ];

  const COMMON_PASSWORDS = new Set([
    '123456', 'password', 'qwerty', 'admin', 'parola', '12345678', 'iloveyou', 'qwerty123', '123456789', 'welcome',
    '1234567890', '12345', '1234567', 'password1', 'password123', 'passw0rd', 'admin123', 'qwertyuiop', 'letmein', 'monkey',
    'dragon', 'football', 'sunshine', 'master', 'shadow', 'abc123', '111111', '000000', 'parola123', 'zdravei', 'bulgaria'
  ]);

  const SEQUENCES = ['01234567890', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'];

  const ATTACK_SCENARIOS = [
    { label: 'Онлайн атака с ограничение (1 000 опита/сек)', speed: 1000 },
    { label: 'Офлайн атака със защитен хеш (10 000 опита/сек)', speed: 10000 },
    { label: 'Мощен GPU клъстер при бърз хеш (10 000 000 000 опита/сек)', speed: 1e10 }
  ];

  const STRENGTH_LEVELS = [
    { key: 'very-weak', label: 'Много слаба', percent: 20 },
    { key: 'weak', label: 'Слаба', percent: 40 },
    { key: 'medium', label: 'Средна', percent: 60 },
    { key: 'strong', label: 'Силна', percent: 80 },
    { key: 'very-strong', label: 'Много силна', percent: 100 }
  ];

  const TIME_UNITS = [
    { max: 59.5, div: 1, one: '1 секунда', many: 'секунди' },
    { max: 59.5 * 60, div: 60, one: '1 минута', many: 'минути' },
    { max: 23.5 * 3600, div: 3600, one: '1 час', many: 'часа' },
    { max: 364.5 * 86400, div: 86400, one: '1 ден', many: 'дни' }
  ];

  // Изчисляване на ентропия
  const formatDecimal = (val) => String(Math.round(val * 10) / 10);
  const formatEntropyText = (val) => (val > 0 ? formatDecimal(val) : '0') + ' бита';
  const calculateEntropy = (length, poolSize) => (length > 0 && poolSize > 0 ? length * Math.log2(poolSize) : 0);

  // Проверка на символите
  function validatePasswordCharacters(password) {
    if (typeof password !== 'string') return { isValid: false, isEmpty: true, message: VALIDATION_ERROR };
    if (password.length === 0) return { isValid: true, isEmpty: true, message: '' };
    for (const ch of password) {
      const code = ch.codePointAt(0);
      if (code < 33 || code > 126) return { isValid: false, isEmpty: false, message: VALIDATION_ERROR };
    }
    return { isValid: true, isEmpty: false, message: '' };
  }

  function hasSequenceOfFour(lower) {
    if (lower.length < 4) return false;
    for (const seq of SEQUENCES) {
      const rev = seq.split('').reverse().join('');
      for (let i = 0; i <= seq.length - 4; i += 1) {
        if (lower.includes(seq.slice(i, i + 4)) || lower.includes(rev.slice(i, i + 4))) return true;
      }
    }
    return false;
  }

  // Търсене на слаби шаблони
  function detectPatterns(password) {
    const lower = password.toLowerCase();
    const alphaCore = lower.replace(/[^a-z]/g, '');
    const isCommonPassword = COMMON_PASSWORDS.has(lower);
    const containsCommonWord = !isCommonPassword && alphaCore.length >= 5 && COMMON_PASSWORDS.has(alphaCore);

    const rules = [
      [isCommonPassword, 45, 'Паролата присъства в списъка с често използвани и лесни за отгатване пароли.'],
      [containsCommonWord, 30, 'Паролата се базира на често използвана речникова дума, което улеснява атаките.'],
      [/(.)\1{3,}/.test(password), 25, 'Открити са повтарящи се поредни символи (напр. aaaa, 1111).'],
      [hasSequenceOfFour(lower), 25, 'Открита е последователност от символи или клавиатурна поредица (напр. 1234, abcd, qwerty).']
    ];

    const warnings = [];
    let penaltyBits = 0;
    rules.forEach(([hit, penalty, text]) => {
      if (hit) { warnings.push(text); penaltyBits += penalty; }
    });
    return { isCommonPassword, containsCommonWord, warnings, penaltyBits };
  }

  // Форматиране на време
  function formatDuration(seconds) {
    if (typeof seconds !== 'number' || Number.isNaN(seconds) || seconds < 0) return '-';
    if (!Number.isFinite(seconds) || seconds > ONE_TRILLION_YEARS_SEC) return 'над 1 трилион години';
    if (seconds < 1) return 'мигновено';

    for (const unit of TIME_UNITS) {
      if (seconds < unit.max) {
        const val = Math.round(seconds / unit.div);
        return val === 1 ? unit.one : val + ' ' + unit.many;
      }
    }

    const years = seconds / SEC_PER_YEAR;
    if (years >= 1e9) {
      const b = Math.round((years / 1e9) * 10) / 10;
      return b >= 1000 ? 'около 1 трилион години' : b === 1 ? '1 милиард години' : formatDecimal(b) + ' милиарда години';
    }
    if (years >= 1e6) {
      const m = Math.round((years / 1e6) * 10) / 10;
      return m === 1 ? '1 милион години' : formatDecimal(m) + ' милиона години';
    }
    const rounded = Math.round(years);
    return rounded === 1 ? '1 година' : rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' години';
  }

  // Време за разбиване
  function estimateCrackTimes(entropy) {
    return ATTACK_SCENARIOS.map((s) => {
      if (!Number.isFinite(entropy) || entropy <= 0) return { label: s.label, formatted: 'мигновено' };
      const log2Sec = entropy - 1 - Math.log2(s.speed);
      return {
        label: s.label,
        formatted: log2Sec > LOG2_MAX_SEC ? 'над 1 трилион години' : formatDuration(Math.pow(2, log2Sec))
      };
    });
  }

  function resolveStrengthLevel(rawEntropy, length, patterns) {
    if (patterns.isCommonPassword) return STRENGTH_LEVELS[0];
    const effective = Math.max(0, rawEntropy - patterns.penaltyBits);
    let idx = effective < 36 ? 0 : effective < 55 ? 1 : effective < 72 ? 2 : effective < 95 ? 3 : 4;
    if ((length < 8 || (patterns.containsCommonWord && length < 16)) && idx > 1) idx = 1;
    return STRENGTH_LEVELS[idx];
  }

  // Пълен анализ на паролата
  function analyzePassword(password) {
    const input = typeof password === 'string' ? password : '';
    const v = validatePasswordCharacters(input);
    const checks = {};
    let poolSize = 0;
    CHECK_RULES.forEach((r) => {
      checks[r.key] = v.isValid && !v.isEmpty && r.test(input);
      if (checks[r.key]) poolSize += r.pool;
    });

    if (v.isEmpty || !v.isValid) {
      return {
        isEmpty: v.isEmpty, isValid: v.isValid, validationMessage: v.message,
        length: v.isEmpty ? 0 : Array.from(input).length, poolSize: 0, entropy: 0, checks, warnings: [],
        strength: v.isEmpty ? { key: 'neutral', label: 'Въведете парола', percent: 0 } : { key: 'invalid', label: 'Невалидни символи', percent: 0 },
        crackTimes: ATTACK_SCENARIOS.map((s) => ({ label: s.label, formatted: '-' }))
      };
    }

    const entropy = calculateEntropy(input.length, poolSize);
    const patterns = detectPatterns(input);
    return {
      isEmpty: false, isValid: true, validationMessage: '', length: input.length, poolSize, entropy, checks,
      warnings: patterns.warnings, strength: resolveStrengthLevel(entropy, input.length, patterns),
      crackTimes: estimateCrackTimes(entropy)
    };
  }

  function getRandomInt(max) {
    if (!max || max <= 0) return 0;
    const buf = new Uint32Array(1);
    const limit = Math.floor(0x100000000 / max) * max;
    let rand;
    do { window.crypto.getRandomValues(buf); rand = buf[0]; } while (rand >= limit);
    return rand % max;
  }

  // Генериране на парола
  function generatePassword(options) {
    const cfg = options || {};
    const targetLen = Number.isFinite(Number(cfg.length)) ? Math.min(64, Math.max(8, Math.round(Number(cfg.length)))) : 16;
    const pools = GENERATOR_GROUPS
      .filter((g) => cfg[g.optKey] !== false)
      .map((g) => (cfg.excludeSimilar ? g.chars.replace(/[0Ol1I]/g, '') : g.chars))
      .filter(Boolean);
    if (!pools.length) return '';

    const chars = pools.map((pool) => pool.charAt(getRandomInt(pool.length)));
    const combined = pools.join('');
    while (chars.length < targetLen) chars.push(combined.charAt(getRandomInt(combined.length)));
    for (let i = chars.length - 1; i > 0; i -= 1) {
      const j = getRandomInt(i + 1);
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join('');
  }

  // Запазване на темата
  function storageTheme(nextTheme) {
    try {
      if (nextTheme) window.localStorage.setItem(THEME_KEY, nextTheme);
      return window.localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
    } catch (err) { return nextTheme || 'light'; }
  }

  // Копиране в клипборда
  async function copyTextToClipboard(text) {
    if (!text) return false;
    if (navigator.clipboard && window.isSecureContext) {
      try { await navigator.clipboard.writeText(text); return true; } catch (err) {}
    }
    const area = Object.assign(document.createElement('textarea'), { value: text });
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;left:0;top:0;opacity:0;pointer-events:none';
    document.body.appendChild(area);
    try { area.focus({ preventScroll: true }); } catch (err) { area.focus(); }
    area.select();
    area.setSelectionRange(0, area.value.length);
    let copied = false;
    try { copied = document.execCommand('copy'); } catch (err) {}
    document.body.removeChild(area);
    return copied;
  }

  document.addEventListener('DOMContentLoaded', function () {
    const $ = (id) => document.getElementById(id);
    const tabButtons = Array.from(document.querySelectorAll('.tab-btn'));
    const tabPanels = Array.from(document.querySelectorAll('.tab-panel'));
    const checklistItems = Array.from(document.querySelectorAll('#analyzer-checklist .checklist-item'));
    const crackTimeCells = Array.from(document.querySelectorAll('#crack-times-tbody .time-cell'));
    const groupCheckboxes = GENERATOR_GROUPS.map((g) => $(g.id));
    let copyTimer = null;

    const setBadge = (el, s) => { el.className = 'strength-badge state-' + s.key; el.textContent = s.label; };
    const resetCopyLabel = () => {
      if (copyTimer) { clearTimeout(copyTimer); copyTimer = null; }
      $('copy-btn-label').textContent = 'Копирай';
    };

    // Смяна на темата
    function applyTheme(theme) {
      const dark = theme === 'dark';
      document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
      $('theme-icon-sun').hidden = !dark;
      $('theme-icon-moon').hidden = dark;
      $('theme-toggle-label').textContent = dark ? 'Светла тема' : 'Тъмна тема';
      $('theme-toggle').setAttribute('aria-label', dark ? 'Превключи към светла тема' : 'Превключи към тъмна тема');
    }
    applyTheme(storageTheme());
    $('theme-toggle').addEventListener('click', () => {
      applyTheme(storageTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'));
    });

    // Превключване на табовете
    function switchTab(target) {
      tabButtons.forEach((b) => {
        const active = b.dataset.tab === target;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', String(active));
        b.setAttribute('tabindex', active ? '0' : '-1');
      });
      tabPanels.forEach((p) => { p.hidden = p.id !== 'panel-' + target; });
    }
    tabButtons.forEach((btn, idx) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
      btn.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        const next = tabButtons[(idx + (e.key === 'ArrowRight' ? 1 : -1) + tabButtons.length) % tabButtons.length];
        switchTab(next.dataset.tab);
        next.focus();
      });
    });

    // Обновяване на анализатора
    function updateAnalyzer() {
      const res = analyzePassword($('analyzer-input').value);
      $('analyzer-validation-text').textContent = res.isValid ? '' : res.validationMessage;
      $('analyzer-validation-warning').hidden = res.isValid;

      setBadge($('strength-badge'), res.strength);
      $('strength-bar-fill').className = 'strength-bar-fill state-' + res.strength.key;
      $('strength-bar-fill').style.width = res.strength.percent + '%';
      $('strength-meter').setAttribute('aria-valuenow', String(res.strength.percent));

      $('metric-length').textContent = res.length + ' знака';
      $('metric-pool').textContent = res.isValid ? String(res.poolSize) : '-';
      $('metric-entropy').textContent = res.isValid ? formatEntropyText(res.entropy) : '-';
      checklistItems.forEach((item) => item.classList.toggle('is-met', Boolean(res.checks[item.dataset.check])));

      const warnList = $('pattern-warnings-list');
      warnList.textContent = '';
      res.warnings.forEach((text) => warnList.appendChild(Object.assign(document.createElement('li'), { textContent: text })));
      $('pattern-warnings-box').hidden = !res.isValid || res.isEmpty || res.warnings.length === 0;
      res.crackTimes.forEach((item, i) => { if (crackTimeCells[i]) crackTimeCells[i].textContent = item.formatted; });
    }

    $('analyzer-input').addEventListener('input', updateAnalyzer);
    $('toggle-visibility-btn').addEventListener('click', function () {
      const input = $('analyzer-input');
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      this.setAttribute('aria-pressed', String(show));
      this.setAttribute('aria-label', show ? 'Скрий паролата' : 'Покажи паролата');
      $('eye-icon-show').hidden = show;
      $('eye-icon-hide').hidden = !show;
    });
    $('clear-password-btn').addEventListener('click', () => { $('analyzer-input').value = ''; updateAnalyzer(); $('analyzer-input').focus(); });
    updateAnalyzer();

    // Обновяване на генератора
    function refreshGenerator() {
      resetCopyLabel();
      const len = Number($('length-slider').value);
      $('length-value').textContent = String(len);
      const options = { length: len, excludeSimilar: $('opt-exclude-similar').checked };
      GENERATOR_GROUPS.forEach((g) => { options[g.optKey] = $(g.id).checked; });
      const pwd = generatePassword(options);
      $('generator-output').textContent = pwd;
      const analysis = analyzePassword(pwd);
      setBadge($('generator-strength-badge'), analysis.strength);
      $('generator-entropy-badge').textContent = formatEntropyText(analysis.entropy);
    }

    const triggerGenerate = () => { $('generator-notice').hidden = true; refreshGenerator(); };
    groupCheckboxes.forEach((cb) => cb.addEventListener('change', (e) => {
      if (groupCheckboxes.every((box) => !box.checked)) {
        e.target.checked = true;
        $('generator-notice').hidden = false;
        return;
      }
      triggerGenerate();
    }));
    $('length-slider').addEventListener('input', triggerGenerate);
    $('opt-exclude-similar').addEventListener('change', refreshGenerator);
    $('generate-btn').addEventListener('click', triggerGenerate);

    $('copy-btn').addEventListener('click', async () => {
      if (!(await copyTextToClipboard($('generator-output').textContent))) return;
      $('copy-btn-label').textContent = 'Копирано!';
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(resetCopyLabel, 2000);
    });
    $('analyze-generated-btn').addEventListener('click', () => {
      const pwd = $('generator-output').textContent;
      if (!pwd) return;
      $('analyzer-input').value = pwd;
      updateAnalyzer();
      switchTab('analyzer');
      $('analyzer-input').focus();
    });
    refreshGenerator();
  });
})();
