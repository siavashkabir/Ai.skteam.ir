import React from 'react';

interface JobStatusCardProps {
  status?: string;
  message?: string;
}

export default function JobStatusCard({ 
  status = 'در حال انجام', 
  message = 'وضعیت job در دسترس نیست؛ اجرای واقعی انجام نشده است.' 
}: JobStatusCardProps) {
  return (
    <div className="p-4 mb-4 rounded-lg border bg-card text-card-foreground shadow-sm">
      <div className="flex items-center gap-2 mb-2">
        <div className="h-3 w-3 rounded-full bg-yellow-500 animate-pulse" />
        <h3 className="font-semibold text-sm">وضعیت کار</h3>
      </div>
      <p className="text-sm text-muted-foreground">{message}</p>
      <div className="mt-2 text-xs text-muted-foreground">وضعیت: {status}</div>
    </div>
  );
}
