import { useEffect, useState } from "react";
import { knownTimeZone } from "../../../../shared/time-zone";

export const useClock = (timeZone?: string) => {
  const [currentDate, setCurrentDate] = useState("");
  const [currentTime, setCurrentTime] = useState("");

  useEffect(() => {
    const zone = knownTimeZone(timeZone) ?? undefined;
    const updateDateTime = () => {
      const now = new Date();

      setCurrentTime(
        now.toLocaleTimeString([], {
          timeZone: zone,
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }),
      );

      setCurrentDate(
        now.toLocaleDateString("en-US", { timeZone: zone, month: "long", day: "numeric" }),
      );
    };

    updateDateTime();
    const timer = setInterval(updateDateTime, 1000);

    return () => clearInterval(timer);
  }, [timeZone]);

  return { currentDate, currentTime };
};
