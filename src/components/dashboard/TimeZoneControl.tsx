import { useId, useState } from "react";
import { Select } from "@/components/Select";
import { t } from "@/lib/i18n";
import { knownTimeZone } from "../../../shared/time-zone";

export function TimeZoneControl({ timeZone, deviceZone, onChange }: {
  timeZone: string | null;
  deviceZone?: string;
  onChange?: (zone: string | null) => void;
}) {
  const label = useId();
  return <div className="space-y-3">
    <div className="space-y-2 text-sm">
      <p id={label}>{t("routines.cron.timeZone")}</p>
      <Select aria-labelledby={label} className="w-full" value={timeZone ? "fixed" : "device"} disabled={!onChange}
        onChange={(event) => onChange?.(event.target.value === "fixed"
          ? knownTimeZone(deviceZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone) ?? "UTC"
          : null)}>
        <option value="device">{t("dashboard.settings.deviceZone")}</option>
        <option value="fixed">{t("dashboard.settings.fixedZone")}</option>
      </Select>
    </div>
    {timeZone && <FixedTimeZoneField key={timeZone} timeZone={timeZone} onChange={onChange} />}
  </div>;
}

function FixedTimeZoneField({ timeZone, onChange }: { timeZone: string; onChange?: (zone: string) => void }) {
  const [value, setValue] = useState(timeZone);
  const [invalid, setInvalid] = useState(false);
  const errorId = useId();
  return <form className="flex flex-col items-start gap-2" onSubmit={(event) => {
    event.preventDefault();
    const zone = knownTimeZone(value.trim());
    setInvalid(!zone);
    if (zone) onChange?.(zone);
  }}>
    <label className="flex w-full flex-col gap-2 text-sm">
      {t("dashboard.settings.zoneId")}
      <input className="ui-input" value={value} disabled={!onChange} aria-invalid={invalid || undefined}
        aria-describedby={invalid ? errorId : undefined} onChange={(event) => {
          setValue(event.target.value);
          setInvalid(false);
        }} />
    </label>
    {onChange && <button className="ui-button ui-button-sm" type="submit">{t("dashboard.settings.saveZone")}</button>}
    {invalid && <p id={errorId} role="alert" className="text-sm text-danger">{t("dashboard.settings.invalidZone")}</p>}
  </form>;
}
