import type { Metadata } from "next";
import {
  Caveat,
  Dancing_Script,
  Geist,
  Geist_Mono,
  Great_Vibes,
  Noto_Sans,
  Playfair_Display,
} from "next/font/google";
import { RealtimeRoot } from "@/components/realtime-root";
import { Toaster } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import "./globals.css";

const playfairDisplayHeading = Playfair_Display({
  subsets: ["latin"],
  variable: "--font-heading",
});

const notoSans = Noto_Sans({ subsets: ["latin"], variable: "--font-sans" });

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const caveat = Caveat({
  subsets: ["latin"],
  variable: "--font-sig-caveat",
});

const dancingScript = Dancing_Script({
  subsets: ["latin"],
  variable: "--font-sig-dancing",
});

const greatVibes = Great_Vibes({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-sig-great-vibes",
});

export const metadata: Metadata = {
  title: "PaperTrail — Client-First PDF Sign, Stamp & Initial",
  description:
    "Upload a PDF, place signatures, initials, stamps, and dates entirely in your browser, flatten with pdf-lib, and verify with SHA-256 checksums.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={cn(
        "h-full",
        "antialiased",
        geistSans.variable,
        geistMono.variable,
        "font-sans",
        notoSans.variable,
        playfairDisplayHeading.variable,
        caveat.variable,
        dancingScript.variable,
        greatVibes.variable,
      )}
    >
      <body className="min-h-full flex flex-col">
        <TooltipProvider>
          <RealtimeRoot>
            <Toaster>{children}</Toaster>
          </RealtimeRoot>
        </TooltipProvider>
      </body>
    </html>
  );
}
