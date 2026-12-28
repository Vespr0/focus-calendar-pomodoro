import { ItemView, WorkspaceLeaf, Platform, setIcon } from 'obsidian';
import { ViewMode, CalendarEntry, PomodoroLogSession, TimeWindow, MilestoneCategory } from '../types';
import { StorageManager } from '../storage';
import { PomodoroManager } from '../pomodoro';
import { PomodoroHeaderComponent } from './PomodoroHeader';
import { WeekViewRenderComponent, TaskEditModal } from './WeekViewRender';
import { MonthViewRenderComponent } from './MonthViewRender';
import { MilestonesViewRenderComponent } from './MilestonesViewRender';
import { StatisticsViewRenderComponent } from './StatisticsViewRender';
import { TimelineViewRenderComponent } from './TimelineViewRender';
import { TimeWindowModal } from './TimeWindowModal';

export const VIEW_TYPE_FOCUS_CALENDAR = 'focus-calendar-pomodoro-view';

export class FocusCalendarView extends ItemView {
  private storage: StorageManager;
  private pomodoro: PomodoroManager;

  private viewMode: ViewMode = 'week';
  private currentDate: Date = new Date();

  private headerComponent: PomodoroHeaderComponent | null = null;
  private weekComponent: WeekViewRenderComponent | null = null;
  private monthComponent: MonthViewRenderComponent | null = null;
  private milestonesComponent: MilestonesViewRenderComponent | null = null;
  private statsComponent: StatisticsViewRenderComponent | null = null;
  private timelineComponent: TimelineViewRenderComponent | null = null;
  private timelineZoomPx: number = 16;
  private timelineScrollLeft: number = -1;

  private entries: CalendarEntry[] = [];
  private pomoLogs: PomodoroLogSession[] = [];
  private windows: TimeWindow[] = [];
  private milestones: MilestoneCategory[] = [];

  constructor(leaf: WorkspaceLeaf, storage: StorageManager, pomodoro: PomodoroManager) {
    super(leaf);
    this.storage = storage;
    this.pomodoro = pomodoro;
  }

  public getViewType(): string {
    return VIEW_TYPE_FOCUS_CALENDAR;
  }

  public getDisplayText(): string {
    return 'Calendar & Focus';
  }

  public getIcon(): string {
    return 'calendar-clock';
  }

  public async onOpen(): Promise<void> {
    await this.refreshData();
    this.renderView();
  }

  public async refreshData(): Promise<void> {
    const targetDate = this.currentDate;
    const year = targetDate.getFullYear();
    const month = targetDate.getMonth();

    this.windows = await this.storage.loadTimeWindows();

    const monthsToLoad = new Set<string>();

    if (this.viewMode === 'timeline') {
      // In timeline view, load baseline range around current date plus active window months
      const start = new Date(year, month - 6, 1);
      for (let i = 0; i < 24; i++) {
        const d = new Date(start.getFullYear(), start.getMonth() + i, 1);
        monthsToLoad.add(this.getYearMonthString(d));
      }
      this.windows.forEach(w => {
        if (w.startDate) monthsToLoad.add(w.startDate.substring(0, 7));
        if (w.endDate) monthsToLoad.add(w.endDate.substring(0, 7));
      });
    } else {
      const prevMonthDate = new Date(year, month - 1, 1);
      const nextMonthDate = new Date(year, month + 1, 1);
      monthsToLoad.add(this.getYearMonthString(prevMonthDate));
      monthsToLoad.add(this.getYearMonthString(targetDate));
      monthsToLoad.add(this.getYearMonthString(nextMonthDate));
    }

    const entryMap = new Map<string, CalendarEntry>();
    const logMap = new Map<string, PomodoroLogSession>();

    for (const ym of monthsToLoad) {
      const monthEntries = await this.storage.loadEntriesForMonth(ym);
      monthEntries.forEach(e => entryMap.set(e.id, e));

      const monthLogs = await this.storage.loadPomodoroLogsForMonth(ym);
      monthLogs.forEach(l => logMap.set(l.id, l));
    }

    this.entries = Array.from(entryMap.values());
    this.pomoLogs = Array.from(logMap.values());

    const currentYearMonth = this.getYearMonthString(targetDate);
    this.milestones = await this.storage.loadMilestonesForMonth(currentYearMonth);
  }

  public renderView(): void {
    const container = this.contentEl;
    container.empty();
    container.addClass('fcp-main-container');

    const navBar = container.createDiv('fcp-nav-bar');

    const leftNav = navBar.createDiv('fcp-nav-left');
    const todayBtn = leftNav.createEl('button', { cls: 'fcp-icon-btn fcp-today-btn', ariaLabel: 'Today' });
    setIcon(todayBtn, 'calendar-check');
    todayBtn.title = 'Today';
    todayBtn.onclick = async () => {
      if (this.viewMode === 'timeline') {
        this.timelineComponent?.scrollToToday(true);
      } else {
        this.currentDate = new Date();
        await this.refreshData();
        this.renderView();
      }
    };

    const prevBtn = leftNav.createEl('button', { cls: 'fcp-icon-btn', ariaLabel: 'Previous' });
    prevBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg>`;
    prevBtn.onclick = async () => {
      if (this.viewMode === 'week') {
        const step = this.isMobileWeekView() ? 3 : 7;
        this.currentDate.setDate(this.currentDate.getDate() - step);
      } else if (this.viewMode === 'month' || this.viewMode === 'milestones') {
        const targetDay = this.currentDate.getDate();
        this.currentDate.setDate(1);
        this.currentDate.setMonth(this.currentDate.getMonth() - 1);
        const daysInNewMonth = new Date(this.currentDate.getFullYear(), this.currentDate.getMonth() + 1, 0).getDate();
        this.currentDate.setDate(Math.min(targetDay, daysInNewMonth));
      }
      await this.refreshData();
      this.renderView();
    };

    const nextBtn = leftNav.createEl('button', { cls: 'fcp-icon-btn', ariaLabel: 'Next' });
    nextBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>`;
    nextBtn.onclick = async () => {
      if (this.viewMode === 'week') {
        const step = this.isMobileWeekView() ? 3 : 7;
        this.currentDate.setDate(this.currentDate.getDate() + step);
      } else if (this.viewMode === 'month' || this.viewMode === 'milestones') {
        const targetDay = this.currentDate.getDate();
        this.currentDate.setDate(1);
        this.currentDate.setMonth(this.currentDate.getMonth() + 1);
        const daysInNewMonth = new Date(this.currentDate.getFullYear(), this.currentDate.getMonth() + 1, 0).getDate();
        this.currentDate.setDate(Math.min(targetDay, daysInNewMonth));
      }
      await this.refreshData();
      this.renderView();
    };

    // In timeline view, hide the section-jump arrows completely
    if (this.viewMode === 'timeline') {
      prevBtn.style.display = 'none';
      nextBtn.style.display = 'none';
    }

    const dateTitle = leftNav.createDiv('fcp-nav-date-title');
    if (this.viewMode === 'week') {
      if (this.isMobileWeekView()) {
        const dates = this.getActiveWeekViewDates();
        dateTitle.textContent = this.formatDateRangeTitle(dates[0], dates[dates.length - 1]);
      } else {
        const { week, year } = this.getWeekNumberAndYear(this.currentDate);
        dateTitle.textContent = `WEEK ${week}, ${year}`;
      }
    } else if (this.viewMode === 'month' || this.viewMode === 'milestones') {
      dateTitle.textContent = this.currentDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }).toUpperCase();
    } else {
      dateTitle.textContent = 'TIMELINE';
    }

    const modeSwitch = navBar.createDiv('fcp-mode-switch');

    const addModeBtn = (mode: ViewMode, iconId: string, titleText: string) => {
      const btn = modeSwitch.createEl('button', {
        cls: `fcp-switch-btn ${this.viewMode === mode ? 'active' : ''}`,
        ariaLabel: titleText
      });
      setIcon(btn, iconId);
      btn.title = titleText;
      btn.onclick = async () => {
        if (this.viewMode !== mode) {
          this.viewMode = mode;
          await this.refreshData();
          this.renderView();
        }
      };
      return btn;
    };

    addModeBtn('week', 'calendar-range', this.isMobileWeekView() ? '3-Day View' : 'Week View');
    addModeBtn('month', 'calendar', 'Month View');
    addModeBtn('milestones', 'milestone', 'Statistics & Milestones');
    addModeBtn('timeline', 'git-commit-horizontal', 'Timeline');

    if (this.viewMode === 'week') {
      const pomoHeaderContainer = container.createDiv('fcp-header-slot');
      const totalHours = this.calculateTotalHours();
      this.headerComponent = new PomodoroHeaderComponent(
        pomoHeaderContainer,
        this.pomodoro,
        this.viewMode,
        totalHours
      );
    } else {
      this.headerComponent = null;
    }

    const viewAreaContainer = container.createDiv('fcp-view-area');

    if (this.weekComponent) {
      this.weekComponent.destroy();
      this.weekComponent = null;
    }
    this.monthComponent = null;
    this.milestonesComponent = null;
    this.statsComponent = null;
    this.timelineComponent = null;

    if (this.viewMode === 'week') {
      const dates = this.getActiveWeekViewDates();
      this.weekComponent = new WeekViewRenderComponent(
        this.app,
        viewAreaContainer,
        dates,
        this.entries,
        {
          onEntryCreate: async (date, startTime, endTime) => {
            const newEntry: CalendarEntry = {
              id: 'entry-' + Date.now(),
              title: '',
              date,
              startTime,
              endTime,
              type: 'task',
              createdAt: Date.now(),
              updatedAt: Date.now()
            };
            this.entries.push(newEntry);
            this.weekComponent?.upsertEntryLocal(newEntry);
            await this.storage.saveEntry(newEntry);
            return newEntry;
          },
          onEntryUpdate: async (entry, oldDate) => {
            entry.updatedAt = Date.now();
            if (oldDate && oldDate !== entry.date) {
              const oldYearMonth = oldDate.substring(0, 7);
              const newYearMonth = entry.date.substring(0, 7);
              if (oldYearMonth !== newYearMonth) {
                await this.storage.deleteEntry(entry.id, oldDate);
              }
            }
            const idx = this.entries.findIndex(e => e.id === entry.id);
            if (idx >= 0) this.entries[idx] = entry;
            else this.entries.push(entry);
            this.weekComponent?.upsertEntryLocal(entry);
            await this.storage.saveEntry(entry);
            this.updateHeaderStats();
          },
          onEntryDelete: async (entry) => {
            await this.storage.deleteEntry(entry.id, entry.date);
            this.entries = this.entries.filter(e => e.id !== entry.id);
            this.weekComponent?.deleteEntryLocal(entry.id);
            if (this.pomodoro.getFocusedTask()?.id === entry.id) {
              this.pomodoro.setFocusedTask(null);
            }
            this.updateHeaderStats();
          },
          onTaskFocus: (entry) => {
            const currentFocused = this.pomodoro.getFocusedTask();
            if (currentFocused?.id === entry.id) {
              this.pomodoro.setFocusedTask(null);
              this.weekComponent?.updateFocusedTask(null);
            } else {
              this.pomodoro.setFocusedTask(entry);
              this.weekComponent?.updateFocusedTask(entry.id);
            }
          },
          getFocusedTaskId: () => this.pomodoro.getFocusedTask()?.id
        },
        this.windows
      );
    } else if (this.viewMode === 'month') {
      this.monthComponent = new MonthViewRenderComponent(
        this.app,
        viewAreaContainer,
        this.currentDate.getFullYear(),
        this.currentDate.getMonth(),
        this.entries,
        this.pomoLogs,
        this.buildDailyHoursMap(),
        {
          onDayClick: async (dateIso) => {
            this.currentDate = new Date(dateIso + 'T12:00:00');
            this.viewMode = 'week';
            await this.refreshData();
            this.renderView();
          },
          onEventClick: (entry) => {
            new TaskEditModal(
              this.app,
              entry,
              async (updated) => {
                await this.storage.saveEntry(updated);
                await this.refreshData();
                this.renderView();
              },
              async (deleted) => {
                await this.storage.deleteEntry(deleted.id, deleted.date);
                await this.refreshData();
                this.renderView();
              },
              this.windows
            ).open();
          }
        }
      );
    } else if (this.viewMode === 'milestones') {
      const ym = this.getYearMonthString(this.currentDate);
      const splitLayout = viewAreaContainer.createDiv('fcp-month-fused-panel');

      const leftPane = splitLayout.createDiv('fcp-month-stats-pane');
      this.statsComponent = new StatisticsViewRenderComponent(
        leftPane,
        this.currentDate.getFullYear(),
        this.currentDate.getMonth(),
        this.pomoLogs
      );

      const rightPane = splitLayout.createDiv('fcp-month-milestones-pane');
      this.milestonesComponent = new MilestonesViewRenderComponent(
        this.app,
        rightPane,
        this.currentDate.getFullYear(),
        this.currentDate.getMonth(),
        this.milestones,
        {
          onSave: async (cats) => {
            this.milestones = cats;
            await this.storage.saveMilestonesForMonth(ym, cats);
          }
        }
      );
    } else {
      this.timelineComponent = new TimelineViewRenderComponent(
        this.app,
        viewAreaContainer,
        this.currentDate,
        this.windows,
        this.entries,
        {
          initialDayWidthPx: this.timelineZoomPx,
          initialScrollLeft: this.timelineScrollLeft,
          onStateChange: (zoom, scroll) => {
            this.timelineZoomPx = zoom;
            this.timelineScrollLeft = scroll;
          },
          onVisibleRangeChange: (rangeStr) => {
            if (this.viewMode === 'timeline') {
              dateTitle.textContent = rangeStr;
            }
          },
          onRequireMonth: async (ym) => {
            const monthEntries = await this.storage.loadEntriesForMonth(ym);
            if (monthEntries.length > 0) {
              const existingIds = new Set(this.entries.map(e => e.id));
              let added = false;
              for (const e of monthEntries) {
                if (!existingIds.has(e.id)) {
                  this.entries.push(e);
                  added = true;
                }
              }
              if (added) {
                this.timelineComponent?.updateData(this.windows, this.entries);
              }
            }
            return monthEntries;
          },
          onWindowClick: (window) => {
            new TimeWindowModal(
              this.app,
              window,
              async (updated) => {
                await this.storage.saveTimeWindow(updated);
                this.windows = await this.storage.loadTimeWindows();
                this.timelineComponent?.updateData(this.windows, this.entries);
              },
              async (windowId) => {
                await this.storage.deleteTimeWindow(windowId);
                this.windows = await this.storage.loadTimeWindows();
                this.timelineComponent?.updateData(this.windows, this.entries);
              }
            ).open();
          },
          onWindowCreate: () => {
            new TimeWindowModal(
              this.app,
              null,
              async (newWin) => {
                await this.storage.saveTimeWindow(newWin);
                this.windows = await this.storage.loadTimeWindows();
                this.timelineComponent?.updateData(this.windows, this.entries);
              }
            ).open();
          },
          onEntryClick: (entry) => {
            new TaskEditModal(
              this.app,
              entry,
              async (updated) => {
                await this.storage.saveEntry(updated);
                const idx = this.entries.findIndex(e => e.id === updated.id);
                if (idx >= 0) this.entries[idx] = updated;
                else this.entries.push(updated);
                this.timelineComponent?.updateData(this.windows, this.entries);
              },
              async (deleted) => {
                await this.storage.deleteEntry(deleted.id, deleted.date);
                this.entries = this.entries.filter(e => e.id !== deleted.id);
                this.timelineComponent?.updateData(this.windows, this.entries);
              },
              this.windows
            ).open();
          },
          onEntryUpdate: async (updated) => {
            await this.storage.saveEntry(updated);
            const idx = this.entries.findIndex(e => e.id === updated.id);
            if (idx >= 0) this.entries[idx] = updated;
            else this.entries.push(updated);
            this.timelineComponent?.updateData(this.windows, this.entries);
          }
        }
      );
    }
  }

  public updateHeaderStats() {
    if (this.headerComponent && this.viewMode !== 'timeline') {
      this.headerComponent.update(
        this.viewMode,
        this.calculateTotalHours()
      );
    }
  }

  private formatDateIso(d: Date): string {
    const y = d.getFullYear();
    const m = (d.getMonth() + 1).toString().padStart(2, '0');
    const day = d.getDate().toString().padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  private buildDailyHoursMap(): Map<string, number> {
    const map = new Map<string, number>();
    this.pomoLogs.forEach(log => {
      if (log.type === 'work' && log.date) {
        const current = map.get(log.date) || 0;
        map.set(log.date, current + (log.durationSeconds / 3600));
      }
    });
    return map;
  }

  private isMobileWeekView(): boolean {
    return Platform.isMobile || (this.contentEl ? this.contentEl.clientWidth <= 680 : false);
  }

  private getActiveWeekViewDates(): Date[] {
    if (this.isMobileWeekView()) {
      const dates: Date[] = [];
      const base = new Date(this.currentDate);
      for (let i = 0; i < 3; i++) {
        const d = new Date(base);
        d.setDate(d.getDate() + i);
        dates.push(d);
      }
      return dates;
    } else {
      const dates: Date[] = [];
      const monday = this.getMondayOfWeek(this.currentDate);
      for (let i = 0; i < 7; i++) {
        const d = new Date(monday);
        d.setDate(d.getDate() + i);
        dates.push(d);
      }
      return dates;
    }
  }

  private formatDateRangeTitle(first: Date, last: Date): string {
    const fMonth = first.toLocaleDateString('en-US', { month: 'short' }).toUpperCase();
    const lMonth = last.toLocaleDateString('en-US', { month: 'short' }).toUpperCase();
    const fYear = first.getFullYear();
    const lYear = last.getFullYear();

    if (fYear !== lYear) {
      return `${fMonth} ${first.getDate()}, ${fYear} – ${lMonth} ${last.getDate()}, ${lYear}`;
    }
    if (fMonth !== lMonth) {
      return `${fMonth} ${first.getDate()} – ${lMonth} ${last.getDate()}, ${fYear}`;
    }
    return `${fMonth} ${first.getDate()} – ${last.getDate()}, ${fYear}`;
  }

  private calculateTotalHours(): number {
    let totalSeconds = 0;
    if (this.viewMode === 'week') {
      const dates = this.getActiveWeekViewDates();
      const firstIso = this.formatDateIso(dates[0]);
      const last = new Date(dates[dates.length - 1]);
      last.setDate(last.getDate() + 1);
      const nextDayAfterLastIso = this.formatDateIso(last);

      this.pomoLogs.forEach(log => {
        if (log.type === 'work' && log.date >= firstIso && log.date < nextDayAfterLastIso) {
          totalSeconds += log.durationSeconds;
        }
      });
    } else {
      const currentYearMonth = this.getYearMonthString(this.currentDate);
      this.pomoLogs.forEach(log => {
        if (log.type === 'work' && log.date && log.date.startsWith(currentYearMonth)) {
          totalSeconds += log.durationSeconds;
        }
      });
    }
    return totalSeconds / 3600;
  }

  private getMondayOfWeek(d: Date): Date {
    const date = new Date(d);
    const day = date.getDay();
    const diff = date.getDate() - day + (day === 0 ? -6 : 1);
    return new Date(date.setDate(diff));
  }

  private getWeekNumberAndYear(d: Date): { week: number; year: number } {
    const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const dayNum = date.getUTCDay() || 7;
    date.setUTCDate(date.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    const week = Math.ceil((((date.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
    return { week, year: date.getUTCFullYear() };
  }

  private getYearMonthString(d: Date): string {
    const y = d.getFullYear();
    const m = (d.getMonth() + 1).toString().padStart(2, '0');
    return `${y}-${m}`;
  }

  public async onClose(): Promise<void> {
    if (this.weekComponent) {
      this.weekComponent.destroy();
      this.weekComponent = null;
    }
    this.monthComponent = null;
    this.milestonesComponent = null;
    this.statsComponent = null;
    this.timelineComponent = null;
    this.monthComponent = null;
    this.milestonesComponent = null;
    this.statsComponent = null;
    this.timelineComponent = null;
    this.headerComponent = null;
  }
}
