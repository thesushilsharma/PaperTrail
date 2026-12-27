"use client";

import { createRealtimeClient } from "@neon/realtime/client";
import { drizzleParsers } from "@neon/realtime-drizzle/client";
import { RealtimeProvider } from "@neon/realtime-react";
import { type ReactNode, useState } from "react";

export function RealtimeRoot({ children }: { children: ReactNode }) {
  const [client] = useState(() => {
    const url = process.env.NEXT_PUBLIC_NEON_REALTIME_URL;
    if (!url) return null;
    return createRealtimeClient({
      url,
      parsers: { ...drizzleParsers },
    });
  });

  if (!client) {
    return <>{children}</>;
  }

  return <RealtimeProvider client={client}>{children}</RealtimeProvider>;
}
