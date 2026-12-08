"use client";
import { useEffect } from "react";

/** Old links pointed at the landing page's "#check" form, which now lives on /check. The # part never reaches the
 *  server, so this redirect has to run in the browser. Keeps ?network=… */
export function CheckHashRedirect() {
  useEffect(() => {
    if (window.location.hash === "#check") window.location.replace(`/check${window.location.search}`);
  }, []);
  return null;
}
