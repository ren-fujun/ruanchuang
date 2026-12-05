import { useState } from "react";
import type { Slot } from "./api";

const weekdays = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const bands = [
  { label: "上午", hours: "08:00–12:00", start: 8 * 60, end: 12 * 60 },
  { label: "下午", hours: "14:00–18:00", start: 14 * 60, end: 18 * 60 },
  { label: "晚上", hours: "19:00–22:00", start: 19 * 60, end: 22 * 60 },
];
const otherBand = { label: "其他时段", hours: "" };
const stamp = (time: string | number) => new Date(new Date(time).getTime() + 8 * 60 * 60 * 1000).toISOString();
const campusDay = (time: string | number) => stamp(time).slice(0, 10);
const campusClock = (time: string) => stamp(time).slice(11, 16);

function shiftDay(day: string, days: number) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function startOfWeek(day: string) {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return shiftDay(day, -((weekday + 6) % 7));
}

function period(slot: Slot) {
  const [hour, minute] = campusClock(slot.startsAt).split(":").map(Number);
  const start = hour * 60 + minute;
  return bands.find(band => start >= band.start && start < band.end) ?? otherBand;
}

function timeRange(slot: Slot) {
  const crossesMidnight = campusDay(slot.startsAt) !== campusDay(slot.endsAt);
  return `${campusClock(slot.startsAt)}–${crossesMidnight ? "次日" : ""}${campusClock(slot.endsAt)}`;
}

export function AppointmentWeek({ slots, selected, onToggle, readOnly=false }: { slots: Slot[]; selected: string[]; onToggle: (id: string) => void;readOnly?:boolean }) {
  const [chosenWeek, setChosenWeek] = useState<string | null>(null);
  const ordered = [...slots].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const currentWeek = startOfWeek(campusDay(Date.now()));
  const firstOpen = ordered.find(slot => slot.available && Date.parse(slot.endsAt) > Date.now());
  const week = chosenWeek ?? (firstOpen ? startOfWeek(campusDay(firstOpen.startsAt)) : currentWeek);
  const days = weekdays.map((label, index) => ({ label, date: shiftDay(week, index) }));
  const weekEnd = days[6].date;
  const visible = ordered.filter(slot => {
    const day = campusDay(slot.startsAt);
    return day >= week && day <= weekEnd;
  });
  const periods = visible.some(slot => period(slot) === otherBand) ? [...bands, otherBand] : bands;
  const selectedSlots = selected.flatMap(id => ordered.filter(slot => slot.id === id));
  const owner = selectedSlots[0]?.counselorId;

  return <div className={"c-appointment-week"+(readOnly?" is-readonly":"")}>
    <div className="c-appointment-week-toolbar">
      <h3 id="appointment-week-dates">{week} 至 {weekEnd}</h3>
      <div className="c-appointment-week-controls" role="group" aria-label="切换课表周次">
        <button type="button" onClick={() => setChosenWeek(shiftDay(week, -7))}>上一周</button>
        <button type="button" onClick={() => setChosenWeek(currentWeek)}>本周</button>
        <button type="button" onClick={() => setChosenWeek(shiftDay(week, 7))}>下一周</button>
      </div>
    </div>
    {!readOnly&&<p className="c-appointment-week-hint">按校园时间显示。最多选同一位辅导员的两个窗口，排满后可候补。</p>}
    <p className="c-appointment-scroll-hint">左右滑动查看整周</p>
    <div key={week} className="c-appointment-scroll" role="region" tabIndex={0} aria-label="一周预约课表，可横向滚动">
      <table className="c-appointment-grid" aria-labelledby="appointment-week-dates">
        <thead><tr>
          <th scope="col">时段</th>
          {days.map(day => <th key={day.date} scope="col">{day.label}<small>{day.date.slice(5)}</small></th>)}
        </tr></thead>
        <tbody>{periods.map(band => <tr key={band.label}>
          <th scope="row">{band.label}{band.hours && <small>{band.hours}</small>}</th>
          {days.map(day => {
            const entries = visible.filter(slot => campusDay(slot.startsAt) === day.date && period(slot) === band);
            return <td key={day.date}>{entries.length ? entries.map(slot => {
              const chosen = selected.includes(slot.id);
              const available = slot.available && Date.parse(slot.endsAt) > Date.now();
              const disabled = readOnly || !available || (!chosen && (selected.length >= 2 || (!!owner && owner !== slot.counselorId)));
              const status = !available ? "已结束" : slot.full ? "普通时段已满" : readOnly ? "已开放" : "可申请";
              const signing = slot.quickSigningAvailable ? "可穿插签字" : "签字可候补";
              return <button type="button" key={slot.id} className="c-appointment-slot" disabled={disabled} data-full={slot.full || undefined}
                aria-pressed={chosen} aria-label={`${day.date} ${timeRange(slot)} ${slot.ownerName} ${status}${available && slot.allowQuickSigning ? ` ${signing}` : ""}`}
                onClick={() => onToggle(slot.id)}>
                <strong>{campusClock(slot.startsAt)}–{campusClock(slot.endsAt)}</strong>
                {campusDay(slot.startsAt) !== campusDay(slot.endsAt) && <small>次日结束</small>}
                <small>{slot.ownerName}</small>
                <small>{status}</small>
                {available && slot.allowQuickSigning && <small>{signing}</small>}
              </button>;
            }) : <span className="c-appointment-cell-empty" aria-label="无开放时段">—</span>}</td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
    {!visible.length && <p className="c-appointment-week-hint">本周没有发布预约窗口。</p>}
    {!!selectedSlots.length && <div className="c-appointment-selection" role="group" aria-label="已选时段">
      <span>已选</span>
      {selectedSlots.map(slot => <button type="button" key={slot.id} onClick={() => onToggle(slot.id)}
        aria-label={`移除 ${campusDay(slot.startsAt)} ${timeRange(slot)}`}>
        {campusDay(slot.startsAt).slice(5)} {timeRange(slot)} <span aria-hidden="true">×</span>
      </button>)}
    </div>}
  </div>;
}
