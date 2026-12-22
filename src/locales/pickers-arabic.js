// ----------------------------------------------------------------------

/**
 * Arabic texts for the MUI X date pickers (they ship none). Same keys as their frFR / enUS
 * locales; spread into the 'ar' theme in locales-config.js.
 */
const views = { hours: 'الساعات', minutes: 'الدقائق', seconds: 'الثواني', meridiem: 'ص / م' };

export const arPickersLocaleText = {
  // Calendar navigation
  previousMonth: 'الشهر السابق',
  nextMonth: 'الشهر التالي',
  // View navigation
  openPreviousView: 'العرض السابق',
  openNextView: 'العرض التالي',
  calendarViewSwitchingButtonAriaLabel: (view) =>
    view === 'year' ? 'عرض السنوات مفتوح، انتقل إلى التقويم' : 'التقويم مفتوح، انتقل إلى السنوات',
  // Range labels
  start: 'البداية',
  end: 'النهاية',
  startDate: 'تاريخ البداية',
  startTime: 'وقت البداية',
  endDate: 'تاريخ النهاية',
  endTime: 'وقت النهاية',
  // Action bar
  cancelButtonLabel: 'إلغاء',
  clearButtonLabel: 'مسح',
  okButtonLabel: 'موافق',
  todayButtonLabel: 'اليوم',
  nextStepButtonLabel: 'التالي',
  // Toolbar titles
  datePickerToolbarTitle: 'اختر التاريخ',
  dateTimePickerToolbarTitle: 'اختر التاريخ والوقت',
  timePickerToolbarTitle: 'اختر الوقت',
  dateRangePickerToolbarTitle: 'اختر الفترة',
  timeRangePickerToolbarTitle: 'اختر الفترة الزمنية',
  // Clock labels
  clockLabelText: (view, formattedTime) =>
    `اختر ${views[view]}. ${formattedTime ? `الوقت المختار ${formattedTime}` : 'لم يتم اختيار وقت'}`,
  hoursClockNumberText: (hours) => `${hours} ساعة`,
  minutesClockNumberText: (minutes) => `${minutes} دقيقة`,
  secondsClockNumberText: (seconds) => `${seconds} ثانية`,
  // Digital clock labels
  selectViewText: (view) => `اختر ${views[view]}`,
  // Calendar labels
  calendarWeekNumberHeaderLabel: 'الأسبوع',
  calendarWeekNumberHeaderText: '#',
  calendarWeekNumberAriaLabelText: (weekNumber) => `الأسبوع ${weekNumber}`,
  calendarWeekNumberText: (weekNumber) => `${weekNumber}`,
  // Open picker labels
  openDatePickerDialogue: (formattedDate) =>
    formattedDate ? `اختر التاريخ، التاريخ المختار ${formattedDate}` : 'اختر التاريخ',
  openTimePickerDialogue: (formattedTime) =>
    formattedTime ? `اختر الوقت، الوقت المختار ${formattedTime}` : 'اختر الوقت',
  openRangePickerDialogue: (formattedRange) =>
    formattedRange ? `اختر الفترة، الفترة المختارة ${formattedRange}` : 'اختر الفترة',
  fieldClearLabel: 'مسح القيمة',
  // Table labels
  timeTableLabel: 'اختر الوقت',
  dateTableLabel: 'اختر التاريخ',
  // Field section placeholders (Latin letters keep the day / month / year order readable in RTL)
  fieldYearPlaceholder: (params) => 'Y'.repeat(params.digitAmount),
  fieldMonthPlaceholder: (params) => (params.contentType === 'letter' ? 'MMMM' : 'MM'),
  fieldDayPlaceholder: () => 'DD',
  fieldWeekDayPlaceholder: (params) => (params.contentType === 'letter' ? 'EEEE' : 'EE'),
  fieldHoursPlaceholder: () => 'hh',
  fieldMinutesPlaceholder: () => 'mm',
  fieldSecondsPlaceholder: () => 'ss',
  fieldMeridiemPlaceholder: () => 'aa',
  // View names
  year: 'السنة',
  month: 'الشهر',
  day: 'اليوم',
  weekDay: 'يوم الأسبوع',
  hours: 'الساعات',
  minutes: 'الدقائق',
  seconds: 'الثواني',
  meridiem: 'ص / م',
  // Common
  empty: 'فارغ',
};

export const arPickers = {
  components: { MuiLocalizationProvider: { defaultProps: { localeText: arPickersLocaleText } } },
};
