/*
 * 小满账本 · 页面交互层
 * 纯逻辑集中在 core.js；这里负责读写 localStorage、渲染和交互反馈。
 */
(function () {
  'use strict';

  var Core = window.LedgerCore;
  if (!Core) {
    throw new Error('小满账本的核心脚本未能加载');
  }

  var VIEWS = ['ledger', 'summary', 'data'];
  var FILTERS = ['all', 'expense', 'income'];
  var MAX_BACKUP_FILE_BYTES = 5 * 1024 * 1024;
  var WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  var CATEGORY_VISUALS = {
    expense: {
      餐饮: { icon: 'utensils', tone: 'apricot' },
      交通: { icon: 'bus', tone: 'blue' },
      购物: { icon: 'bag', tone: 'rose' },
      日用: { icon: 'basket', tone: 'olive' },
      居住: { icon: 'home', tone: 'green' },
      娱乐: { icon: 'game', tone: 'violet' },
      医疗: { icon: 'medical', tone: 'teal' },
      其他: { icon: 'more', tone: 'sand' }
    },
    income: {
      工资: { icon: 'briefcase', tone: 'forest' },
      奖金: { icon: 'gift', tone: 'gold' },
      兼职: { icon: 'clock', tone: 'sky' },
      理财: { icon: 'trend', tone: 'indigo' },
      其他: { icon: 'more', tone: 'sand' }
    }
  };

  function $(selector, root) {
    return (root || document).querySelector(selector);
  }

  function $$(selector, root) {
    return Array.from((root || document).querySelectorAll(selector));
  }

  var els = {
    quickCard: $('.quick-card'),
    quickTypeGroup: $('#quick-type-group'),
    quickAmount: $('#quick-amount'),
    quickAmountBox: $('#quick-amount-box'),
    quickAmountError: $('#quick-amount-error'),
    quickDate: $('#quick-date'),
    quickNote: $('#quick-note'),
    quickCategoryGrid: $('#quick-category-grid'),
    quickModeLabel: $('#quick-mode-label'),
    ledgerGroups: $('#ledger-groups'),
    ledgerEmpty: $('#ledger-empty'),
    ledgerEmptyTitle: $('#ledger-empty-title'),
    ledgerEmptyDesc: $('#ledger-empty-desc'),
    ledgerEmptyAction: $('#ledger-empty-action'),
    ledgerCount: $('#ledger-count'),
    storageAlert: $('#storage-alert'),
    storageAlertText: $('#storage-alert-text'),
    expenseAmount: $('[data-expense-amount]'),
    incomeTotal: $('[data-income-total]'),
    balanceTotal: $('[data-balance-total]'),
    summaryBalance: $('[data-summary-balance]'),
    summaryBalanceSign: $('#summary-balance-sign'),
    expenseBreakdown: $('#expense-breakdown'),
    incomeBreakdown: $('#income-breakdown'),
    statRecordCount: $('#stat-record-count'),
    statMonthCount: $('#stat-month-count'),
    statStorageSize: $('#stat-storage-size'),
    backupFeedback: $('#backup-feedback'),
    backupFileInput: $('#backup-file-input'),
    editDialog: $('#edit-dialog'),
    editForm: $('#edit-form'),
    editTitle: $('#edit-title'),
    editTypeGroup: $('#edit-type-group'),
    editAmount: $('#edit-amount'),
    editAmountBox: $('#edit-amount-box'),
    editAmountError: $('#edit-amount-error'),
    editCategoryLegend: $('#edit-category-legend'),
    editCategoryGrid: $('#edit-category-grid'),
    editCategoryError: $('#edit-category-error'),
    editDate: $('#edit-date'),
    editDateError: $('#edit-date-error'),
    editNote: $('#edit-note'),
    confirmDialog: $('#confirm-dialog'),
    confirmEyebrow: $('#confirm-eyebrow'),
    confirmTitle: $('#confirm-title'),
    confirmMessage: $('#confirm-message'),
    confirmOk: $('#confirm-ok'),
    confirmCancel: $('#confirm-cancel'),
    monthDialog: $('#month-dialog'),
    monthDialogTitle: $('#month-dialog-title'),
    monthYearLabel: $('#month-year-label'),
    monthGrid: $('#month-grid'),
    yearPrev: $('#year-prev'),
    yearNext: $('#year-next'),
    toastRegion: $('#toast-region'),
    filterButtons: $$('.filter-group [data-filter]')
  };

  var state = {
    records: [],
    view: 'ledger',
    selectedMonth: Core.getLocalMonthString(),
    filter: 'all',
    quickType: 'expense',
    editingId: null,
    editType: 'expense',
    editCategory: null,
    monthPickerYear: Number(Core.getLocalMonthString().slice(0, 4)),
    storageError: false,
    storageErrorMessage: '',
    highlightId: null,
    backupFeedback: null
  };

  var confirmResolver = null;
  var toastTimer = null;
  var highlightTimer = null;

  /* ------------------------------------------------------------------------
     Small helpers
     ------------------------------------------------------------------------ */

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
    });
  }

  function icon(iconName, extraClass) {
    return (
      '<svg class="icon' +
      (extraClass ? ' ' + extraClass : '') +
      '" aria-hidden="true"><use href="#i-' +
      iconName +
      '"></use></svg>'
    );
  }

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  function yuan(cents) {
    return '¥' + Core.formatAmount(cents);
  }

  function signedYuan(cents, plusForPositive) {
    if (cents < 0) return '-¥' + Core.formatAmount(Math.abs(cents));
    if (cents > 0 && plusForPositive) return '+¥' + Core.formatAmount(cents);
    return '¥' + Core.formatAmount(cents);
  }

  function categoryVisual(type, category) {
    var map = CATEGORY_VISUALS[type] || {};
    return map[category] || { icon: 'more', tone: 'sand' };
  }

  function categoryIconHtml(type, category, extraClass) {
    var visual = categoryVisual(type, category);
    return (
      '<span class="category-icon ' +
      (extraClass || '') +
      ' tone-' +
      visual.tone +
      '" aria-hidden="true">' +
      icon(visual.icon) +
      '</span>'
    );
  }

  function showToast(message, tone) {
    var kind = tone === 'error' ? 'error' : 'success';
    window.clearTimeout(toastTimer);
    els.toastRegion.innerHTML =
      '<div class="toast toast--' +
      kind +
      '" role="' +
      (kind === 'error' ? 'alert' : 'status') +
      '">' +
      icon(kind === 'error' ? 'warning' : 'check') +
      '<span>' +
      escapeHtml(message) +
      '</span></div>';
    toastTimer = window.setTimeout(
      function () {
        els.toastRegion.innerHTML = '';
      },
      kind === 'error' ? 4200 : 2700
    );
  }

  /* ------------------------------------------------------------------------
     Storage
     ------------------------------------------------------------------------ */

  function readRecordsFromStorage() {
    var raw;
    try {
      raw = window.localStorage.getItem(Core.STORAGE_KEY);
    } catch (error) {
      state.storageError = true;
      state.storageErrorMessage = '浏览器阻止了本地存储，账本暂时无法读取或保存。请检查隐私设置后刷新页面。';
      state.records = [];
      return;
    }

    if (raw === null || raw === '') {
      state.storageError = false;
      state.storageErrorMessage = '';
      state.records = [];
      return;
    }

    try {
      var parsed = JSON.parse(raw);
      var result = Core.validateStoredState(parsed);
      if (!result.ok) throw new Error(result.message);
      state.records = result.records;
      state.storageError = false;
      state.storageErrorMessage = '';
    } catch (error) {
      // 不覆盖损坏的原数据，先停用写入，等待用户用有效备份恢复。
      state.records = [];
      state.storageError = true;
      state.storageErrorMessage =
        '无法读取当前浏览器里的账本，原数据尚未被改动。为避免覆盖，记账已暂停；请到「数据」恢复一份有效备份。';
    }
  }

  function commitRecords(nextRecords, options) {
    var opts = options || {};
    if (state.storageError && !opts.allowRepair) {
      showToast('本地账本暂时无法保存，请先到「数据」恢复一份有效备份', 'error');
      return false;
    }

    try {
      var serialized = JSON.stringify({ version: 1, records: nextRecords });
      window.localStorage.setItem(Core.STORAGE_KEY, serialized);
    } catch (error) {
      showToast('保存失败：浏览器本地存储不可用或空间不足。现有记录没有被改动，请先导出备份。', 'error');
      return false;
    }

    state.records = nextRecords;
    state.storageError = false;
    state.storageErrorMessage = '';
    return true;
  }

  /* ------------------------------------------------------------------------
     View switching and month controls
     ------------------------------------------------------------------------ */

  function syncView() {
    $$('.view').forEach(function (section) {
      section.hidden = section.dataset.view !== state.view;
    });
    $$('.nav-item').forEach(function (button) {
      if (button.dataset.nav === state.view) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
  }

  function setView(view) {
    if (!VIEWS.includes(view)) return;
    var changed = state.view !== view;
    state.view = view;
    syncView();
    renderAll();
    if (changed) {
      window.scrollTo(0, 0);
    }
  }

  function changeMonth(monthString) {
    if (!Core.isValidMonthString(monthString)) return;
    state.selectedMonth = monthString;
    renderAll();
  }

  function clampYear(year) {
    return Math.max(1900, Math.min(2100, year));
  }

  function openMonthPicker() {
    state.monthPickerYear = clampYear(Number(state.selectedMonth.slice(0, 4)));
    renderMonthPicker();
    if (!els.monthDialog.open) els.monthDialog.showModal();
    window.requestAnimationFrame(function () {
      els.monthDialogTitle.focus();
    });
  }

  function closeMonthPicker() {
    if (els.monthDialog.open) els.monthDialog.close();
  }

  function renderMonthPicker() {
    var year = state.monthPickerYear;
    var recordMonths = new Set(Core.getRecordMonths(state.records));
    var currentMonth = Core.getLocalMonthString();
    els.monthYearLabel.textContent = year + '年';
    els.yearPrev.disabled = year <= 1900;
    els.yearNext.disabled = year >= 2100;

    var cells = '';
    for (var month = 1; month <= 12; month += 1) {
      var key = year + '-' + pad2(month);
      var isSelected = key === state.selectedMonth;
      var isCurrent = key === currentMonth;
      var hasRecords = recordMonths.has(key);
      var classes = 'month-cell' + (isSelected ? ' is-selected' : '') + (isCurrent ? ' is-current' : '');
      var accessible =
        year +
        '年' +
        month +
        '月' +
        (isCurrent ? '，本月' : '') +
        (hasRecords ? '，有记录' : '') +
        (isSelected ? '，已选择' : '');
      cells +=
        '<button type="button" class="' +
        classes +
        '" data-pick-month="' +
        month +
        '" aria-pressed="' +
        String(isSelected) +
        '" aria-label="' +
        accessible +
        '"><span>' +
        month +
        '月</span>' +
        (isCurrent
          ? '<small>本月</small>'
          : hasRecords
            ? '<span class="month-dot" aria-hidden="true"></span>'
            : '') +
        '</button>';
    }
    els.monthGrid.innerHTML = cells;
  }

  /* ------------------------------------------------------------------------
     Quick categories + quick add
     ------------------------------------------------------------------------ */

  function quickCategoryButton(category) {
    var type = state.quickType;
    var label = Core.TYPE_LABELS[type];
    var visual = categoryVisual(type, category);
    return (
      '<button type="button" class="category-btn" data-quick-category="' +
      escapeHtml(category) +
      '" aria-label="' +
      escapeHtml(label + '分类：' + category + '，点选后立即保存') +
      '">' +
      '<span class="category-icon tone-' +
      visual.tone +
      '" aria-hidden="true">' +
      icon(visual.icon) +
      '</span>' +
      '<span class="category-name">' +
      escapeHtml(category) +
      '</span></button>'
    );
  }

  function renderQuickCategories() {
    var type = state.quickType;
    var label = Core.TYPE_LABELS[type];
    els.quickTypeGroup.dataset.type = type;
    $$('[data-quick-type]', els.quickTypeGroup).forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.dataset.quickType === type));
    });
    els.quickCard.dataset.type = type;
    els.quickCategoryGrid.dataset.type = type;
    els.quickCategoryGrid.innerHTML = Core.CATEGORIES[type].map(quickCategoryButton).join('');
    els.quickModeLabel.textContent = label + ' · ' + Core.CATEGORIES[type].length + ' 类';
  }

  function setQuickType(type) {
    if (!Object.prototype.hasOwnProperty.call(Core.TYPE_LABELS, type) || state.quickType === type) return;
    state.quickType = type;
    clearQuickAmountError();
    renderQuickCategories();
  }

  function setQuickAmountError(message) {
    els.quickAmountError.textContent = message;
    els.quickAmountError.hidden = false;
    els.quickAmountBox.classList.add('has-error');
    els.quickAmount.setAttribute('aria-invalid', 'true');
  }

  function clearQuickAmountError() {
    els.quickAmountError.textContent = '';
    els.quickAmountError.hidden = true;
    els.quickAmountBox.classList.remove('has-error');
    els.quickAmount.removeAttribute('aria-invalid');
  }

  function handleQuickAdd(category) {
    var type = state.quickType;
    if (!Core.CATEGORIES[type].includes(category)) return;

    var parsed = Core.parseAmountToCents(els.quickAmount.value);
    if (!parsed.ok) {
      setQuickAmountError(parsed.message);
      els.quickAmount.focus();
      return;
    }
    clearQuickAmountError();

    var rawDate = els.quickDate.value;
    var date = rawDate && Core.isValidDateString(rawDate) ? rawDate : Core.getLocalDateString();
    var note = els.quickNote.value.trim();
    if (note.length > Core.MAX_NOTE_LENGTH) {
      showToast('备注不能超过 ' + Core.MAX_NOTE_LENGTH + ' 字', 'error');
      els.quickNote.focus();
      return;
    }

    var record;
    try {
      record = Core.createRecord(
        { type: type, amountCents: parsed.cents, category: category, date: date, note: note },
        { now: new Date().toISOString() }
      );
    } catch (error) {
      showToast('这笔记录未能保存：' + error.message, 'error');
      return;
    }

    if (!commitRecords(state.records.concat(record))) return;

    // 新记录一定要在流水里立即出现：日期落到其他月份或筛选不匹配时，自动切回去。
    state.selectedMonth = Core.monthOfDate(record.date);
    if (state.filter !== 'all' && state.filter !== record.type) state.filter = 'all';
    state.highlightId = record.id;

    els.quickAmount.value = '';
    els.quickNote.value = '';
    els.quickDate.value = Core.getLocalDateString();
    clearQuickAmountError();
    renderAll();

    var sign = record.type === 'expense' ? '-' : '+';
    showToast('已记下：' + category + ' ' + sign + yuan(record.amountCents));
  }

  /* ------------------------------------------------------------------------
     Read-only renders: overview, ledger, summary, data
     ------------------------------------------------------------------------ */

  function setAmountParentLongClass(element, textLength) {
    if (!element) return;
    var parent = element.closest('.overview-amount');
    if (parent) parent.classList.toggle('is-long', textLength > 12);
  }

  function renderStorageAlert() {
    els.storageAlert.hidden = !state.storageError;
    if (state.storageError) {
      els.storageAlertText.textContent =
        state.storageErrorMessage ||
        '无法读取或保存本地账本。为避免覆盖原数据，请先到「数据」恢复一份有效备份。';
    } else {
      els.storageAlertText.textContent = '';
    }
  }

  function renderMonthLabels() {
    var label = Core.formatMonthLabel(state.selectedMonth);
    var isCurrent = state.selectedMonth === Core.getLocalMonthString();
    $$('[data-month-label]').forEach(function (element) {
      element.textContent = label;
    });
    $$('[data-current-month-tag]').forEach(function (element) {
      element.hidden = !isCurrent;
    });
  }

  function renderOverview() {
    var summary = Core.getMonthSummary(state.records, state.selectedMonth);
    var expenseText = Core.formatAmount(summary.expenseCents);
    var balanceText = signedYuan(summary.balanceCents, false);
    var incomeText = yuan(summary.incomeCents);

    els.expenseAmount.textContent = expenseText;
    setAmountParentLongClass(els.expenseAmount, expenseText.length);
    els.incomeTotal.textContent = incomeText;
    els.balanceTotal.textContent = balanceText;

    var absoluteBalance = Core.formatAmount(Math.abs(summary.balanceCents));
    els.summaryBalance.textContent = absoluteBalance;
    els.summaryBalanceSign.hidden = summary.balanceCents >= 0;
    setAmountParentLongClass(els.summaryBalance, absoluteBalance.length);

    $$('[data-summary-income]').forEach(function (element) {
      element.textContent = incomeText;
    });
    $$('[data-summary-expense]').forEach(function (element) {
      element.textContent = yuan(summary.expenseCents);
    });
  }

  function dateHeadingInfo(dateString) {
    var parts = dateString.split('-');
    var year = Number(parts[0]);
    var month = Number(parts[1]);
    var day = Number(parts[2]);
    var date = new Date(year, month - 1, day);
    var today = new Date();
    var todayKey = Core.getLocalDateString(today);
    var yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    var yesterdayKey = Core.getLocalDateString(yesterday);
    var tag = dateString === todayKey ? '今天' : dateString === yesterdayKey ? '昨天' : '';
    var sameYear = year === today.getFullYear();
    return {
      primary: (sameYear ? '' : year + '年') + month + '月' + day + '日',
      weekday: WEEKDAYS[date.getDay()],
      tag: tag,
      aria: year + '年' + month + '月' + day + '日 ' + WEEKDAYS[date.getDay()]
    };
  }

  function shortRecordDate(dateString) {
    var parts = dateString.split('-');
    var year = Number(parts[0]);
    var month = Number(parts[1]);
    var day = Number(parts[2]);
    var today = new Date();
    return (year === today.getFullYear() ? '' : year + '年') + month + '月' + day + '日';
  }

  function recordRowHtml(record) {
    var visual = categoryVisual(record.type, record.category);
    var typeLabel = Core.TYPE_LABELS[record.type];
    var sign = record.type === 'expense' ? '-' : '+';
    var amountText = Core.formatAmount(record.amountCents);
    var shortDate = shortRecordDate(record.date);
    var highlightClass = state.highlightId === record.id ? ' is-new' : '';
    var aria =
      record.date +
      '，' +
      typeLabel +
      '，' +
      record.category +
      '，金额 ' +
      amountText +
      ' 元' +
      (record.note ? '，备注：' + record.note : '') +
      '。点按修改或删除';
    var noteHtml = record.note
      ? '<span class="record-note" title="' + escapeHtml(record.note) + '">' + escapeHtml(record.note) + '</span>'
      : '';

    return (
      '<button type="button" class="record-item' +
      highlightClass +
      '" data-record-id="' +
      escapeHtml(record.id) +
      '" aria-label="' +
      escapeHtml(aria) +
      '">' +
      '<span class="category-icon tone-' +
      visual.tone +
      '" aria-hidden="true">' +
      icon(visual.icon) +
      '</span>' +
      '<span class="record-content">' +
      '<span class="record-title-line">' +
      '<span class="record-category">' +
      escapeHtml(record.category) +
      '</span>' +
      '<span class="type-badge type-badge--' +
      record.type +
      '">' +
      typeLabel +
      '</span>' +
      '</span>' +
      noteHtml +
      '<span class="record-date">' +
      shortDate +
      '</span>' +
      '</span>' +
      '<span class="record-amount' +
      (record.type === 'income' ? ' record-amount--income' : '') +
      '">' +
      sign +
      '¥' +
      amountText +
      '</span>' +
      icon('chevron-right', 'record-chevron') +
      '</button>'
    );
  }

  function ledgerGroupHtml(group) {
    var info = dateHeadingInfo(group.date);
    var rows = group.records.map(recordRowHtml).join('');
    return (
      '<section class="date-group" aria-label="' +
      escapeHtml(info.aria) +
      '">' +
      '<h4 class="date-heading">' +
      '<span class="date-primary">' +
      escapeHtml(info.primary) +
      '</span>' +
      '<span class="date-weekday">' +
      escapeHtml(info.weekday) +
      '</span>' +
      (info.tag ? '<span class="date-tag">' + escapeHtml(info.tag) + '</span>' : '') +
      '<span class="date-count">' +
      group.records.length +
      ' 笔</span>' +
      '</h4>' +
      '<div class="record-list">' +
      rows +
      '</div></section>'
    );
  }

  function renderLedger() {
    var filtered = Core.filterRecords(state.records, { month: state.selectedMonth, type: state.filter });
    var monthRecords = Core.filterRecords(state.records, { month: state.selectedMonth, type: 'all' });
    var groups = Core.groupRecordsByDate(filtered);

    els.ledgerCount.textContent = filtered.length + ' 笔';
    els.filterButtons.forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.dataset.filter === state.filter));
    });

    els.ledgerGroups.innerHTML = groups.map(ledgerGroupHtml).join('');
    var isEmpty = groups.length === 0;
    els.ledgerGroups.hidden = isEmpty;
    els.ledgerEmpty.hidden = !isEmpty;

    if (isEmpty) {
      if (monthRecords.length === 0) {
        els.ledgerEmptyTitle.textContent = '这个月还没有流水';
        els.ledgerEmptyDesc.textContent = '输入金额，点一个分类，第一笔就记下了。';
        els.ledgerEmptyAction.hidden = true;
      } else {
        var typeLabel = Core.TYPE_LABELS[state.filter] || '';
        els.ledgerEmptyTitle.textContent = '这个月没有' + typeLabel + '记录';
        els.ledgerEmptyDesc.textContent =
          state.filter === 'income'
            ? '切到「全部」或「支出」看看，也可以在上面记一笔收入。'
            : '切到「全部」或「收入」看看，也可以在上面记一笔支出。';
        els.ledgerEmptyAction.hidden = false;
      }
    }

    window.clearTimeout(highlightTimer);
    if (state.highlightId) {
      var highlightedId = state.highlightId;
      highlightTimer = window.setTimeout(function () {
        if (state.highlightId === highlightedId) {
          $$('.record-item.is-new').forEach(function (element) {
            element.classList.remove('is-new');
          });
          state.highlightId = null;
        }
      }, 1850);
    }
  }

  function breakdownRowHtml(entry, type, typeTotalCents, maxCents) {
    var visual = categoryVisual(type, entry.category);
    var width = maxCents > 0 ? Math.max(4, Math.round((entry.totalCents / maxCents) * 100)) : 0;
    var share = typeTotalCents > 0 ? (entry.totalCents / typeTotalCents) * 100 : 0;
    var shareText = share.toFixed(1) + '%';
    var fillClass = type === 'income' ? ' breakdown-bar-fill--income' : '';
    return (
      '<div class="breakdown-row" data-breakdown-category="' +
      escapeHtml(entry.category) +
      '">' +
      '<span class="category-icon tone-' +
      visual.tone +
      '" aria-hidden="true">' +
      icon(visual.icon) +
      '</span>' +
      '<div class="breakdown-row-main">' +
      '<div class="breakdown-row-top">' +
      '<span class="breakdown-name">' +
      escapeHtml(entry.category) +
      '</span>' +
      '<strong class="breakdown-amount">' +
      yuan(entry.totalCents) +
      '</strong>' +
      '</div>' +
      '<div class="breakdown-bar-line">' +
      '<div class="breakdown-bar" aria-hidden="true"><span class="breakdown-bar-fill' +
      fillClass +
      '" style="width:' +
      width +
      '%"></span></div>' +
      '<span class="breakdown-share">' +
      shareText +
      '</span>' +
      '</div>' +
      '</div></div>'
    );
  }

  function emptyBreakdownHtml(type) {
    var label = Core.TYPE_LABELS[type];
    return (
      '<div class="breakdown-empty">' +
      icon(type === 'income' ? 'trend' : 'receipt') +
      '<strong>本月还没有' +
      label +
      '记录</strong>' +
      '<span>记下一笔' +
      label +
      '后，这里会自动按分类从高到低排列。</span>' +
      '</div>'
    );
  }

  function renderSummaryBreakdowns() {
    var summary = Core.getMonthSummary(state.records, state.selectedMonth);
    var maxExpense = summary.expenses.length ? summary.expenses[0].totalCents : 0;
    var maxIncome = summary.incomes.length ? summary.incomes[0].totalCents : 0;

    els.expenseBreakdown.innerHTML = summary.expenses.length
      ? summary.expenses
          .map(function (entry) {
            return breakdownRowHtml(entry, 'expense', summary.expenseCents, maxExpense);
          })
          .join('')
      : emptyBreakdownHtml('expense');
    els.incomeBreakdown.innerHTML = summary.incomes.length
      ? summary.incomes
          .map(function (entry) {
            return breakdownRowHtml(entry, 'income', summary.incomeCents, maxIncome);
          })
          .join('')
      : emptyBreakdownHtml('income');
  }

  function renderBackupFeedback() {
    var feedback = state.backupFeedback;
    if (!feedback) {
      els.backupFeedback.hidden = true;
      els.backupFeedback.className = 'backup-feedback';
      els.backupFeedback.innerHTML = '';
      return;
    }
    var iconName = feedback.kind === 'error' ? 'warning' : feedback.kind === 'success' ? 'check' : 'shield';
    els.backupFeedback.hidden = false;
    els.backupFeedback.className = 'backup-feedback backup-feedback--' + feedback.kind;
    els.backupFeedback.innerHTML =
      icon(iconName) +
      '<div><strong>' +
      escapeHtml(feedback.title) +
      '</strong><span>' +
      escapeHtml(feedback.detail) +
      '</span></div>';
  }

  function setBackupFeedback(kind, title, detail) {
    state.backupFeedback = { kind: kind, title: title, detail: detail };
    renderBackupFeedback();
  }

  function renderDataView() {
    els.statRecordCount.textContent = String(state.records.length);
    els.statMonthCount.textContent = String(Core.getRecordMonths(state.records).length);

    var bytes;
    var payload = JSON.stringify({ version: 1, records: state.records });
    try {
      bytes = new Blob([payload]).size;
    } catch (error) {
      bytes = payload.length;
    }
    var kilobytes = Math.max(0.1, bytes / 1024);
    els.statStorageSize.textContent = kilobytes >= 10 ? String(Math.round(kilobytes)) : kilobytes.toFixed(1);
    renderBackupFeedback();
  }

  function renderAll() {
    renderStorageAlert();
    renderMonthLabels();
    renderOverview();
    renderLedger();
    renderSummaryBreakdowns();
    renderDataView();
  }

  /* ------------------------------------------------------------------------
     Edit flow
     ------------------------------------------------------------------------ */

  function editCategoryButton(category) {
    var type = state.editType;
    var visual = categoryVisual(type, category);
    var pressed = state.editCategory === category;
    return (
      '<button type="button" class="category-btn" data-edit-category="' +
      escapeHtml(category) +
      '" aria-pressed="' +
      String(pressed) +
      '">' +
      '<span class="category-icon tone-' +
      visual.tone +
      '" aria-hidden="true">' +
      icon(visual.icon) +
      '</span>' +
      '<span class="category-name">' +
      escapeHtml(category) +
      '</span></button>'
    );
  }

  function renderEditCategories() {
    var type = state.editType;
    els.editTypeGroup.dataset.type = type;
    $$('[data-edit-type]', els.editTypeGroup).forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.dataset.editType === type));
    });
    els.editCategoryGrid.dataset.type = type;
    els.editCategoryGrid.innerHTML = Core.CATEGORIES[type].map(editCategoryButton).join('');
    els.editCategoryLegend.textContent = '分类 · ' + Core.TYPE_LABELS[type];
  }

  function setEditAmountError(message) {
    els.editAmountError.textContent = message;
    els.editAmountError.hidden = false;
    els.editAmountBox.classList.add('has-error');
    els.editAmount.setAttribute('aria-invalid', 'true');
  }

  function clearEditAmountError() {
    els.editAmountError.textContent = '';
    els.editAmountError.hidden = true;
    els.editAmountBox.classList.remove('has-error');
    els.editAmount.removeAttribute('aria-invalid');
  }

  function setEditCategoryError(message) {
    els.editCategoryError.textContent = message;
    els.editCategoryError.hidden = false;
  }

  function clearEditCategoryError() {
    els.editCategoryError.textContent = '';
    els.editCategoryError.hidden = true;
  }

  function setEditDateError(message) {
    els.editDateError.textContent = message;
    els.editDateError.hidden = false;
    els.editDate.setAttribute('aria-invalid', 'true');
  }

  function clearEditDateError() {
    els.editDateError.textContent = '';
    els.editDateError.hidden = true;
    els.editDate.removeAttribute('aria-invalid');
  }

  function clearEditErrors() {
    clearEditAmountError();
    clearEditCategoryError();
    clearEditDateError();
  }

  function openEdit(recordId) {
    var record = state.records.find(function (item) {
      return item.id === recordId;
    });
    if (!record) return;

    state.editingId = record.id;
    state.editType = record.type;
    state.editCategory = record.category;
    els.editAmount.value = Core.formatAmountPlain(record.amountCents);
    els.editDate.value = record.date;
    els.editNote.value = record.note;
    clearEditErrors();
    renderEditCategories();

    if (!els.editDialog.open) els.editDialog.showModal();
    window.requestAnimationFrame(function () {
      els.editTitle.focus();
    });
  }

  function closeEditDialog() {
    if (els.editDialog.open) els.editDialog.close();
  }

  function setEditType(type) {
    if (!Object.prototype.hasOwnProperty.call(Core.TYPE_LABELS, type) || state.editType === type) return;
    state.editType = type;
    state.editCategory = null;
    clearEditCategoryError();
    renderEditCategories();
  }

  function setEditCategory(category) {
    if (!Core.CATEGORIES[state.editType].includes(category)) return;
    state.editCategory = category;
    clearEditCategoryError();
    // 只更新选中态，不重建按钮，键盘焦点会留在刚选中的分类上。
    $$('[data-edit-category]', els.editCategoryGrid).forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.dataset.editCategory === category));
    });
  }

  function saveEdit(event) {
    if (event) event.preventDefault();
    if (!state.editingId) return;

    var record = state.records.find(function (item) {
      return item.id === state.editingId;
    });
    if (!record) {
      closeEditDialog();
      return;
    }

    var firstInvalid = null;
    var parsed = Core.parseAmountToCents(els.editAmount.value);
    if (!parsed.ok) {
      setEditAmountError(parsed.message);
      firstInvalid = els.editAmount;
    } else {
      clearEditAmountError();
    }

    if (!state.editCategory || !Core.CATEGORIES[state.editType].includes(state.editCategory)) {
      setEditCategoryError('请选择一个' + Core.TYPE_LABELS[state.editType] + '分类');
      if (!firstInvalid) firstInvalid = $('[data-edit-category]', els.editCategoryGrid);
    } else {
      clearEditCategoryError();
    }

    var rawDate = els.editDate.value;
    var date = rawDate || Core.getLocalDateString();
    if (rawDate && !Core.isValidDateString(rawDate)) {
      setEditDateError('请选择有效日期，或留空按今天记账');
      if (!firstInvalid) firstInvalid = els.editDate;
    } else {
      clearEditDateError();
    }

    var note = els.editNote.value.trim();
    if (note.length > Core.MAX_NOTE_LENGTH) {
      showToast('备注不能超过 ' + Core.MAX_NOTE_LENGTH + ' 字', 'error');
      if (!firstInvalid) firstInvalid = els.editNote;
    }

    if (firstInvalid) {
      firstInvalid.focus();
      return;
    }

    var updated = {
      id: record.id,
      type: state.editType,
      amountCents: parsed.cents,
      category: state.editCategory,
      date: date,
      note: note,
      createdAt: record.createdAt,
      updatedAt: new Date().toISOString()
    };
    var nextRecords = state.records.map(function (item) {
      return item.id === updated.id ? updated : item;
    });
    if (!commitRecords(nextRecords)) return;

    state.selectedMonth = Core.monthOfDate(updated.date);
    if (state.filter !== 'all' && state.filter !== updated.type) state.filter = 'all';
    state.highlightId = updated.id;

    closeEditDialog();
    renderAll();
    showToast('已保存修改，流水和汇总已更新');
  }

  async function deleteEditingRecord() {
    if (!state.editingId) return;
    var record = state.records.find(function (item) {
      return item.id === state.editingId;
    });
    if (!record) return;

    var summaryLine =
      shortRecordDate(record.date) +
      ' · ' +
      Core.TYPE_LABELS[record.type] +
      ' · ' +
      record.category +
      ' · ' +
      (record.type === 'expense' ? '-' : '+') +
      yuan(record.amountCents);
    var noteLine = record.note ? '\n备注：' + record.note : '';
    var confirmed = await askConfirm({
      eyebrow: '删除记录',
      title: '确定删除这笔记录吗？',
      message: summaryLine + noteLine + '\n\n删除后无法恢复，当月流水和汇总会立即更新。',
      confirmLabel: '确认删除',
      cancelLabel: '取消'
    });
    if (!confirmed) return;

    var idToDelete = state.editingId;
    var nextRecords = state.records.filter(function (item) {
      return item.id !== idToDelete;
    });
    if (!commitRecords(nextRecords)) return;

    state.highlightId = null;
    closeEditDialog();
    renderAll();
    showToast('已删除，当月流水和汇总已更新');
  }

  /* ------------------------------------------------------------------------
     Confirm dialog
     ------------------------------------------------------------------------ */

  function askConfirm(options) {
    if (confirmResolver) settleConfirm(false);

    els.confirmEyebrow.textContent = options.eyebrow || '请确认';
    els.confirmTitle.textContent = options.title;
    els.confirmMessage.textContent = options.message;
    els.confirmOk.textContent = options.confirmLabel || '确认';
    els.confirmCancel.textContent = options.cancelLabel || '取消';
    if (!els.confirmDialog.open) els.confirmDialog.showModal();

    return new Promise(function (resolve) {
      confirmResolver = resolve;
    });
  }

  function settleConfirm(value) {
    var resolver = confirmResolver;
    confirmResolver = null;
    if (els.confirmDialog.open) els.confirmDialog.close();
    if (resolver) resolver(Boolean(value));
  }

  /* ------------------------------------------------------------------------
     Backup: export and restore
     ------------------------------------------------------------------------ */

  function exportBackup() {
    var now = new Date();
    var backup = Core.buildBackup(state.records, now.toISOString());
    var serialized = JSON.stringify(backup, null, 2);
    var datePart = Core.getLocalDateString(now).replace(/-/g, '');
    var timePart = pad2(now.getHours()) + pad2(now.getMinutes());
    var filename = 'xiaoman-ledger-backup-' + datePart + '-' + timePart + '.json';

    try {
      var blob = new Blob([serialized], { type: 'application/json;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 1500);
    } catch (error) {
      setBackupFeedback('error', '导出失败', '浏览器未能生成下载文件，请重试或更换浏览器。当前账本没有受到影响。');
      showToast('导出失败，请重试', 'error');
      return;
    }

    setBackupFeedback(
      'success',
      '备份已导出',
      filename + ' · 包含 ' + state.records.length + ' 笔记录。请把下载的文件保存到安全的位置。'
    );
    showToast('备份已导出');
  }

  async function handleBackupFile(file) {
    if (!file) return;
    state.backupFeedback = null;
    renderBackupFeedback();

    if (file.size > MAX_BACKUP_FILE_BYTES) {
      setBackupFeedback(
        'error',
        '备份文件过大',
        '请选择由小满账本导出的 JSON 备份文件（不超过 5 MB）。现有数据没有被改动。'
      );
      showToast('无法恢复：备份文件过大，当前数据未改动', 'error');
      return;
    }

    var text;
    try {
      text = await file.text();
    } catch (error) {
      setBackupFeedback('error', '无法读取这份文件', '请确认文件仍在原位置且可以访问。现有数据没有被改动。');
      showToast('无法读取备份文件，当前数据未改动', 'error');
      return;
    }

    var parsed;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      setBackupFeedback(
        'error',
        '备份文件格式不符',
        '文件不是有效的 JSON，可能已经损坏。现有数据没有被改动。'
      );
      showToast('备份文件无效，当前数据未改动', 'error');
      return;
    }

    var validation = Core.validateBackup(parsed);
    if (!validation.ok) {
      setBackupFeedback(
        'error',
        '备份文件格式不符',
        validation.message + '。现有数据没有被改动。'
      );
      showToast('备份文件无效，当前数据未改动', 'error');
      return;
    }

    var restoredRecords = validation.records;
    var months = Core.getRecordMonths(restoredRecords);
    var rangeText;
    if (restoredRecords.length === 0) {
      rangeText = '这是一份空账本，不包含任何记录';
    } else if (months.length === 1) {
      rangeText = '记录属于 ' + Core.formatMonthLabel(months[0]) + '，共 ' + restoredRecords.length + ' 笔';
    } else {
      rangeText =
        '记录覆盖 ' +
        Core.formatMonthLabel(months[months.length - 1]) +
        ' 至 ' +
        Core.formatMonthLabel(months[0]) +
        '，共 ' +
        restoredRecords.length +
        ' 笔';
    }

    var confirmed = await askConfirm({
      eyebrow: '恢复备份',
      title: '将覆盖当前数据',
      message:
        '这份备份中' +
        rangeText +
        '。\n恢复后会覆盖当前账本中的 ' +
        state.records.length +
        ' 笔记录，完整替换原数据，此操作无法撤销。',
      confirmLabel: '确认覆盖并恢复',
      cancelLabel: '先不恢复'
    });

    if (!confirmed) {
      setBackupFeedback('info', '已取消恢复', '当前数据没有被改动。');
      return;
    }

    if (!commitRecords(restoredRecords, { allowRepair: true })) {
      setBackupFeedback('error', '恢复失败', '浏览器未能写入本地存储，当前数据没有改变。请检查存储空间后重试。');
      return;
    }

    state.filter = 'all';
    state.selectedMonth = Core.getRecordMonths(restoredRecords)[0] || Core.getLocalMonthString();
    state.highlightId = null;
    state.backupFeedback = {
      kind: 'success',
      title: '已从备份恢复',
      detail: '已恢复 ' + restoredRecords.length + ' 笔记录，账本字段和月度汇总均已与备份一致。'
    };
    renderAll();
    showToast('已从备份恢复 ' + restoredRecords.length + ' 笔记录');
  }

  /* ------------------------------------------------------------------------
     Events
     ------------------------------------------------------------------------ */

  function handleDocumentClick(event) {
    var target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    var navButton = target.closest('[data-nav]');
    if (navButton) {
      setView(navButton.dataset.nav);
      return;
    }

    var stepButton = target.closest('[data-month-step]');
    if (stepButton) {
      changeMonth(Core.shiftMonth(state.selectedMonth, Number(stepButton.dataset.monthStep)));
      return;
    }

    if (target.closest('[data-open-month-picker]')) {
      openMonthPicker();
      return;
    }

    var filterButton = target.closest('[data-filter]');
    if (filterButton) {
      var filter = filterButton.dataset.filter;
      if (FILTERS.includes(filter)) {
        state.filter = filter;
        renderLedger();
      }
      return;
    }

    var quickTypeButton = target.closest('[data-quick-type]');
    if (quickTypeButton) {
      setQuickType(quickTypeButton.dataset.quickType);
      return;
    }

    var quickCategoryButtonEl = target.closest('[data-quick-category]');
    if (quickCategoryButtonEl) {
      handleQuickAdd(quickCategoryButtonEl.dataset.quickCategory);
      return;
    }

    var recordButton = target.closest('[data-record-id]');
    if (recordButton && els.ledgerGroups.contains(recordButton)) {
      openEdit(recordButton.dataset.recordId);
      return;
    }

    if (target.closest('[data-close-edit]')) {
      closeEditDialog();
      return;
    }

    if (target.closest('#edit-delete')) {
      deleteEditingRecord();
      return;
    }

    var editTypeButton = target.closest('[data-edit-type]');
    if (editTypeButton) {
      setEditType(editTypeButton.dataset.editType);
      return;
    }

    var editCategoryButtonEl = target.closest('[data-edit-category]');
    if (editCategoryButtonEl) {
      setEditCategory(editCategoryButtonEl.dataset.editCategory);
      return;
    }

    if (target.closest('#export-backup')) {
      exportBackup();
      return;
    }

    if (target.closest('#import-backup')) {
      els.backupFileInput.click();
      return;
    }

    var monthCell = target.closest('[data-pick-month]');
    if (monthCell) {
      var picked = state.monthPickerYear + '-' + pad2(Number(monthCell.dataset.pickMonth));
      closeMonthPicker();
      changeMonth(picked);
      return;
    }

    if (target.closest('#month-close')) {
      closeMonthPicker();
      return;
    }

    if (target.closest('#this-month-button')) {
      closeMonthPicker();
      changeMonth(Core.getLocalMonthString());
      return;
    }

    if (target.closest('#year-prev')) {
      state.monthPickerYear = clampYear(state.monthPickerYear - 1);
      renderMonthPicker();
      return;
    }

    if (target.closest('#year-next')) {
      state.monthPickerYear = clampYear(state.monthPickerYear + 1);
      renderMonthPicker();
    }
  }

  function bindEvents() {
    document.addEventListener('click', handleDocumentClick);

    els.quickAmount.addEventListener('input', function () {
      if (!els.quickAmountError.hidden) clearQuickAmountError();
    });

    els.editAmount.addEventListener('input', function () {
      if (!els.editAmountError.hidden) clearEditAmountError();
    });

    els.editDate.addEventListener('input', function () {
      if (!els.editDateError.hidden) clearEditDateError();
    });

    els.editForm.addEventListener('submit', saveEdit);

    els.editDialog.addEventListener('click', function (event) {
      if (event.target === els.editDialog) closeEditDialog();
    });
    els.editDialog.addEventListener('close', function () {
      state.editingId = null;
      state.editCategory = null;
      clearEditErrors();
    });

    els.confirmOk.addEventListener('click', function () {
      settleConfirm(true);
    });
    els.confirmCancel.addEventListener('click', function () {
      settleConfirm(false);
    });
    els.confirmDialog.addEventListener('cancel', function (event) {
      event.preventDefault();
      settleConfirm(false);
    });
    els.confirmDialog.addEventListener('click', function (event) {
      if (event.target === els.confirmDialog) settleConfirm(false);
    });
    els.confirmDialog.addEventListener('close', function () {
      if (confirmResolver) settleConfirm(false);
    });

    els.monthDialog.addEventListener('click', function (event) {
      if (event.target === els.monthDialog) closeMonthPicker();
    });

    els.backupFileInput.addEventListener('change', async function () {
      var file = els.backupFileInput.files && els.backupFileInput.files[0];
      // 先清空，保证取消恢复或失败后仍可再次选择同一个文件并触发 change。
      els.backupFileInput.value = '';
      if (file) await handleBackupFile(file);
    });

    window.addEventListener('storage', function (event) {
      if (event.key !== Core.STORAGE_KEY) return;
      if (els.editDialog.open || els.confirmDialog.open) return;
      readRecordsFromStorage();
      renderAll();
    });
  }

  function init() {
    els.quickDate.value = Core.getLocalDateString();
    readRecordsFromStorage();
    bindEvents();
    renderQuickCategories();
    renderAll();
    syncView();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
