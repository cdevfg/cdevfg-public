/*
 * 小满账本 · 纯逻辑层
 * 不依赖页面或任何第三方库，可在浏览器和 Node.js 中直接使用。
 * 金额始终以「分」的整数保存和计算，避免浮点误差。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.LedgerCore = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var APP_NAME = '小满账本';
  var APP_VERSION = '1.0.0';
  var STORAGE_KEY = 'xiaoman-ledger:v1';
  var BACKUP_FORMAT = 'xiaoman-ledger-backup';
  var BACKUP_VERSION = 1;
  var MAX_AMOUNT_CENTS = 999999999999; // ¥9,999,999,999.99
  var MAX_NOTE_LENGTH = 100;

  var CATEGORIES = Object.freeze({
    expense: Object.freeze(['餐饮', '交通', '购物', '日用', '居住', '娱乐', '医疗', '其他']),
    income: Object.freeze(['工资', '奖金', '兼职', '理财', '其他'])
  });

  var TYPE_LABELS = Object.freeze({ expense: '支出', income: '收入' });

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function hasOwn(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
  }

  function isLeapYear(year) {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  }

  function daysInMonth(year, month) {
    var days = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    return days[month - 1];
  }

  function isValidDateString(value) {
    if (typeof value !== 'string') return false;
    var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return false;
    var year = Number(match[1]);
    var month = Number(match[2]);
    var day = Number(match[3]);
    return year >= 1000 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
  }

  function isValidMonthString(value) {
    return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && Number(value.slice(0, 4)) >= 1000;
  }

  function isValidTimestamp(value) {
    return typeof value === 'string' && value.length > 0 && !Number.isNaN(Date.parse(value));
  }

  function getLocalDateString(date) {
    var current = date instanceof Date ? date : new Date();
    return current.getFullYear() + '-' + pad2(current.getMonth() + 1) + '-' + pad2(current.getDate());
  }

  function getLocalMonthString(date) {
    return getLocalDateString(date).slice(0, 7);
  }

  function monthOfDate(dateString) {
    return dateString.slice(0, 7);
  }

  function shiftMonth(monthString, delta) {
    if (!isValidMonthString(monthString)) throw new TypeError('月份格式无效');
    var year = Number(monthString.slice(0, 4));
    var month = Number(monthString.slice(5, 7));
    var shifted = new Date(Date.UTC(year, month - 1 + delta, 1));
    return String(shifted.getUTCFullYear()).padStart(4, '0') + '-' + pad2(shifted.getUTCMonth() + 1);
  }

  function formatMonthLabel(monthString) {
    if (!isValidMonthString(monthString)) return '';
    return Number(monthString.slice(0, 4)) + '年' + Number(monthString.slice(5, 7)) + '月';
  }

  function amountFailure(code, message) {
    return { ok: false, code: code, message: message };
  }

  /**
   * 把用户输入的金额转换为整数分。
   * 只接受十进制数字，最多两位小数；不使用浮点数参与金额换算。
   */
  function parseAmountToCents(input) {
    var raw = input === null || input === undefined ? '' : String(input).trim();
    if (raw === '') return amountFailure('EMPTY', '请输入金额');

    if (raw.charAt(0) === '-') {
      if (/^-(\d+(?:\.\d*)?|\.\d+)$/.test(raw)) {
        return amountFailure('NOT_POSITIVE', '金额必须大于 0');
      }
      return amountFailure('INVALID', '请输入有效金额，例如 25.50');
    }

    var match = /^(\d*)(?:\.(\d*))?$/.exec(raw);
    if (!match || (match[1] === '' && (match[2] === undefined || match[2] === ''))) {
      return amountFailure('INVALID', '请输入有效金额，例如 25.50');
    }

    var wholeRaw = match[1] || '0';
    var fractionRaw = match[2] === undefined ? '' : match[2];

    if (fractionRaw.length > 2) {
      return amountFailure('TOO_MANY_DECIMALS', '金额最多保留两位小数');
    }

    var whole = wholeRaw.replace(/^0+(?=\d)/, '');
    if (whole.length > 10) {
      return amountFailure('TOO_LARGE', '金额过大，单笔最多 ¥9,999,999,999.99');
    }

    var centsBig = BigInt(whole) * 100n + BigInt((fractionRaw + '00').slice(0, 2));
    if (centsBig === 0n) return amountFailure('ZERO', '金额必须大于 0');
    if (centsBig > BigInt(MAX_AMOUNT_CENTS)) {
      return amountFailure('TOO_LARGE', '金额过大，单笔最多 ¥9,999,999,999.99');
    }

    return { ok: true, cents: Number(centsBig) };
  }

  function formatAmount(cents, options) {
    if (!Number.isSafeInteger(cents)) throw new TypeError('金额必须是整数分');
    var grouping = !options || options.grouping !== false;
    var sign = cents < 0 ? '-' : '';
    var absolute = Math.abs(cents);
    var whole = Math.floor(absolute / 100);
    var fraction = pad2(absolute % 100);
    var wholeText = String(whole);
    if (grouping) wholeText = wholeText.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return sign + wholeText + '.' + fraction;
  }

  function formatAmountPlain(cents) {
    return formatAmount(cents, { grouping: false });
  }

  function generateId() {
    if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
      return 'r_' + globalThis.crypto.randomUUID();
    }
    return 'r_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 12);
  }

  function isValidId(value) {
    return typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value);
  }

  function validateRecordValues(record) {
    if (record.type !== 'expense' && record.type !== 'income') return '收支类型无效';
    if (!CATEGORIES[record.type].includes(record.category)) return '分类与收支类型不匹配';
    if (!Number.isSafeInteger(record.amountCents) || record.amountCents <= 0 || record.amountCents > MAX_AMOUNT_CENTS) {
      return '金额无效';
    }
    if (!isValidDateString(record.date)) return '日期无效';
    if (typeof record.note !== 'string' || record.note.length > MAX_NOTE_LENGTH) return '备注无效';
    if (!isValidId(record.id)) return '记录编号无效';
    if (!isValidTimestamp(record.createdAt) || !isValidTimestamp(record.updatedAt)) return '时间信息无效';
    return '';
  }

  /**
   * 新建一条合法记录。传入字段不合法时抛出异常，绝不生成半成品。
   */
  function createRecord(input, options) {
    var opts = options || {};
    var timestamp = opts.now === undefined ? new Date().toISOString() : new Date(opts.now).toISOString();
    var record = {
      id: opts.id === undefined ? generateId() : opts.id,
      type: input.type,
      amountCents: input.amountCents,
      category: input.category,
      date: input.date,
      note: typeof input.note === 'string' ? input.note : '',
      createdAt: timestamp,
      updatedAt: timestamp
    };
    var error = validateRecordValues(record);
    if (error) throw new TypeError(error);
    return record;
  }

  function compareRecordAscending(a, b) {
    return (
      a.date.localeCompare(b.date) ||
      Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
      a.id.localeCompare(b.id)
    );
  }

  function compareRecordDescending(a, b) {
    return (
      b.date.localeCompare(a.date) ||
      Date.parse(b.createdAt) - Date.parse(a.createdAt) ||
      b.id.localeCompare(a.id)
    );
  }

  /**
   * 返回指定月份、指定类型的记录，按日期由近到远排序。
   * 同一天内，较晚创建的记录排在前面。
   */
  function filterRecords(records, options) {
    var opts = options || {};
    var month = opts.month || null;
    var type = opts.type || 'all';
    return records
      .filter(function (record) {
        if (month && monthOfDate(record.date) !== month) return false;
        if (type !== 'all' && record.type !== type) return false;
        return true;
      })
      .slice()
      .sort(compareRecordDescending);
  }

  function groupRecordsByDate(records) {
    var sorted = records.slice().sort(compareRecordDescending);
    var groups = [];
    var byDate = new Map();
    sorted.forEach(function (record) {
      var group = byDate.get(record.date);
      if (!group) {
        group = { date: record.date, records: [] };
        byDate.set(record.date, group);
        groups.push(group);
      }
      group.records.push(record);
    });
    return groups;
  }

  function sortCategoryTotals(map, type) {
    var order = CATEGORIES[type];
    return Array.from(map.values()).sort(function (a, b) {
      return b.totalCents - a.totalCents || order.indexOf(a.category) - order.indexOf(b.category);
    });
  }

  /**
   * 仅汇总指定自然月，所有合计均为整数分。
   */
  function getMonthSummary(records, monthString) {
    var incomeMap = new Map();
    var expenseMap = new Map();
    var incomeCents = 0;
    var expenseCents = 0;

    records.forEach(function (record) {
      if (monthOfDate(record.date) !== monthString) return;
      var map = record.type === 'income' ? incomeMap : record.type === 'expense' ? expenseMap : null;
      if (!map) return;
      var current = map.get(record.category);
      if (!current) {
        current = { category: record.category, totalCents: 0, count: 0 };
        map.set(record.category, current);
      }
      current.totalCents += record.amountCents;
      current.count += 1;
      if (record.type === 'income') incomeCents += record.amountCents;
      else expenseCents += record.amountCents;
    });

    return {
      month: monthString,
      incomeCents: incomeCents,
      expenseCents: expenseCents,
      balanceCents: incomeCents - expenseCents,
      incomes: sortCategoryTotals(incomeMap, 'income'),
      expenses: sortCategoryTotals(expenseMap, 'expense')
    };
  }

  function getRecordMonths(records) {
    var months = new Set();
    records.forEach(function (record) {
      months.add(monthOfDate(record.date));
    });
    return Array.from(months).sort(function (a, b) {
      return b.localeCompare(a);
    });
  }

  function buildBackup(records, exportedAt) {
    var exportTime = isValidTimestamp(exportedAt) ? exportedAt : new Date().toISOString();
    return {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      app: APP_NAME,
      appVersion: APP_VERSION,
      exportedAt: exportTime,
      records: records
        .slice()
        .sort(compareRecordAscending)
        .map(function (record) {
          return {
            id: record.id,
            type: record.type,
            amount: formatAmountPlain(record.amountCents),
            category: record.category,
            date: record.date,
            note: record.note,
            createdAt: record.createdAt,
            updatedAt: record.updatedAt
          };
        })
    };
  }

  function backupFailure(code, message) {
    return { ok: false, code: code, message: message };
  }

  /**
   * 严格校验并归一化备份文件。只有返回 ok: true 时，调用方才能覆盖现有数据。
   */
  function validateBackup(input, options) {
    var opts = options || {};
    if (!isPlainObject(input)) {
      return backupFailure('NOT_OBJECT', '备份文件的顶层必须是一个 JSON 对象');
    }
    if (input.format !== BACKUP_FORMAT) {
      return backupFailure('WRONG_FORMAT', '这不是小满账本的备份文件');
    }
    if (!hasOwn(input, 'version')) {
      return backupFailure('MISSING_VERSION', '备份文件缺少版本信息');
    }
    if (input.version !== BACKUP_VERSION) {
      return backupFailure('UNSUPPORTED_VERSION', '暂不支持这个备份版本，请使用 v1 备份文件');
    }
    if (!Array.isArray(input.records)) {
      return backupFailure('MISSING_RECORDS', '备份文件中缺少记录列表');
    }

    var fallbackNow = new Date(opts.now === undefined ? Date.now() : opts.now).toISOString();
    var fallbackStamp = isValidTimestamp(input.exportedAt) ? input.exportedAt : fallbackNow;
    if (hasOwn(input, 'exportedAt') && input.exportedAt !== null && !isValidTimestamp(input.exportedAt)) {
      return backupFailure('BAD_EXPORTED_AT', '备份文件的导出时间无效');
    }

    var normalized = [];
    var seenIds = new Set();

    for (var index = 0; index < input.records.length; index += 1) {
      var source = input.records[index];
      var label = '第 ' + (index + 1) + ' 笔记录';
      if (!isPlainObject(source)) return backupFailure('BAD_RECORD', label + '格式无效');
      if (source.type !== 'expense' && source.type !== 'income') {
        return backupFailure('BAD_TYPE', label + '的收支类型无效');
      }
      if (typeof source.category !== 'string' || !CATEGORIES[source.type].includes(source.category)) {
        return backupFailure('BAD_CATEGORY', label + '的分类不属于对应的收支类型');
      }

      var amountInput;
      if (typeof source.amount === 'string') amountInput = source.amount;
      else if (typeof source.amount === 'number' && Number.isFinite(source.amount)) amountInput = String(source.amount);
      else return backupFailure('BAD_AMOUNT', label + '的金额格式无效');
      var parsedAmount = parseAmountToCents(amountInput);
      if (!parsedAmount.ok) {
        return backupFailure('BAD_AMOUNT', label + '的金额无效：' + parsedAmount.message);
      }

      if (!isValidDateString(source.date)) {
        return backupFailure('BAD_DATE', label + '的日期无效');
      }

      var note = source.note === undefined ? '' : source.note;
      if (typeof note !== 'string' || note.length > MAX_NOTE_LENGTH) {
        return backupFailure('BAD_NOTE', label + '的备注无效或超过 ' + MAX_NOTE_LENGTH + ' 字');
      }

      var id;
      if (source.id === undefined) {
        do {
          id = generateId();
        } while (seenIds.has(id));
      } else {
        if (!isValidId(source.id)) return backupFailure('BAD_ID', label + '的编号格式无效');
        if (seenIds.has(source.id)) return backupFailure('DUPLICATE_ID', label + '与其他记录的编号重复');
        id = source.id;
      }
      seenIds.add(id);

      var createdAt = source.createdAt === undefined ? fallbackStamp : source.createdAt;
      var updatedAt = source.updatedAt === undefined ? createdAt : source.updatedAt;
      if (!isValidTimestamp(createdAt) || !isValidTimestamp(updatedAt)) {
        return backupFailure('BAD_TIMESTAMP', label + '的时间信息无效');
      }

      normalized.push({
        id: id,
        type: source.type,
        amountCents: parsedAmount.cents,
        category: source.category,
        date: source.date,
        note: note,
        createdAt: createdAt,
        updatedAt: updatedAt
      });
    }

    return { ok: true, records: normalized, exportedAt: fallbackStamp };
  }

  /**
   * 校验 localStorage 中的内部数据。损坏时返回错误，不自动用空账本覆盖。
   */
  function validateStoredState(input) {
    if (!isPlainObject(input)) return backupFailure('BAD_STATE', '本地账本格式无效');
    if (input.version !== 1) return backupFailure('BAD_STATE_VERSION', '本地账本版本不受支持');
    if (!Array.isArray(input.records)) return backupFailure('BAD_STATE_RECORDS', '本地账本缺少记录列表');
    var seenIds = new Set();
    var records = [];
    for (var index = 0; index < input.records.length; index += 1) {
      var source = input.records[index];
      if (!isPlainObject(source)) return backupFailure('BAD_STATE_RECORD', '本地账本记录格式无效');
      var record = {
        id: source.id,
        type: source.type,
        amountCents: source.amountCents,
        category: source.category,
        date: source.date,
        note: source.note,
        createdAt: source.createdAt,
        updatedAt: source.updatedAt
      };
      var error = validateRecordValues(record);
      if (error) return backupFailure('BAD_STATE_RECORD', '本地账本记录无效：' + error);
      if (seenIds.has(record.id)) return backupFailure('BAD_STATE_RECORD', '本地账本中存在重复记录');
      seenIds.add(record.id);
      records.push(record);
    }
    return { ok: true, records: records };
  }

  return Object.freeze({
    APP_NAME: APP_NAME,
    APP_VERSION: APP_VERSION,
    STORAGE_KEY: STORAGE_KEY,
    BACKUP_FORMAT: BACKUP_FORMAT,
    BACKUP_VERSION: BACKUP_VERSION,
    MAX_AMOUNT_CENTS: MAX_AMOUNT_CENTS,
    MAX_NOTE_LENGTH: MAX_NOTE_LENGTH,
    CATEGORIES: CATEGORIES,
    TYPE_LABELS: TYPE_LABELS,
    parseAmountToCents: parseAmountToCents,
    formatAmount: formatAmount,
    formatAmountPlain: formatAmountPlain,
    formatMonthLabel: formatMonthLabel,
    isValidDateString: isValidDateString,
    isValidMonthString: isValidMonthString,
    getLocalDateString: getLocalDateString,
    getLocalMonthString: getLocalMonthString,
    monthOfDate: monthOfDate,
    shiftMonth: shiftMonth,
    generateId: generateId,
    isValidId: isValidId,
    createRecord: createRecord,
    compareRecordAscending: compareRecordAscending,
    compareRecordDescending: compareRecordDescending,
    filterRecords: filterRecords,
    groupRecordsByDate: groupRecordsByDate,
    getMonthSummary: getMonthSummary,
    getRecordMonths: getRecordMonths,
    buildBackup: buildBackup,
    validateBackup: validateBackup,
    validateStoredState: validateStoredState
  });
});
