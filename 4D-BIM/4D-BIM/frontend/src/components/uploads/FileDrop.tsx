"use client";

import { useRef, useState } from "react";
import { UploadCloud, FileCheck2 } from "lucide-react";
import { cn } from "@/lib/cn";

interface Props {
  accept: string;
  label: string;
  hint?: string;
  disabled?: boolean;
  progress?: number | null;
  onFile: (file: File) => void;
}

export function FileDrop({ accept, label, hint, disabled, progress, onFile }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [name, setName] = useState<string | null>(null);

  const pick = (f?: File | null) => {
    if (!f || disabled) return;
    setName(f.name);
    onFile(f);
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => !disabled && input.current?.click()}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        pick(e.dataTransfer.files?.[0]);
      }}
      className={cn(
        "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-6 text-center transition-colors",
        over ? "border-brand-500 bg-brand-50" : "border-slate-300 bg-slate-50 hover:border-slate-400",
        disabled && "cursor-not-allowed opacity-60",
      )}
    >
      {name ? <FileCheck2 className="h-7 w-7 text-brand-600" /> : <UploadCloud className="h-7 w-7 text-slate-400" />}
      <div className="text-sm font-medium text-slate-700">{name ?? label}</div>
      {hint && <div className="text-xs text-slate-500">{hint}</div>}
      {progress !== null && progress !== undefined && (
        <div className="mt-1 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-slate-200">
          <div className="h-full bg-brand-600 transition-all" style={{ width: `${progress}%` }} />
        </div>
      )}
      <input
        ref={input}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
