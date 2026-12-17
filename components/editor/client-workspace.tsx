"use client";

import dynamic from "next/dynamic";
import { Files } from "lucide-react";

const Workspace = dynamic(
  () => import("./workspace").then((module) => module.Workspace),
  {
    ssr: false,
    loading: () => (
      <div className="initializing">
        <span className="brand-mark">
          <Files size={22} />
        </span>
        <strong>PDFKit</strong>
      </div>
    ),
  },
);
export function ClientWorkspace() {
  return <Workspace />;
}
