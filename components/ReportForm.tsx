import { reportAction } from "@/app/rides/actions";

export default function ReportForm({
  rideId,
  userId,
  label = "Report",
  back,
}: {
  rideId?: string;
  userId?: string;
  label?: string;
  back: string;
}) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer select-none text-muted underline-offset-2 hover:underline">{label}</summary>
      <form action={reportAction} className="mt-2 space-y-2">
        {rideId && <input type="hidden" name="ride_id" value={rideId} />}
        {userId && <input type="hidden" name="reported_user_id" value={userId} />}
        <input type="hidden" name="back" value={back} />
        <textarea name="reason" required maxLength={1000} rows={3} placeholder="What happened?" className="field py-3" />
        <button className="btn-danger w-full">Send report</button>
      </form>
    </details>
  );
}
