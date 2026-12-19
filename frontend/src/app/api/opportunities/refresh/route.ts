import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";

// Allow enough time for the backend to wake from a cold start (Render free).
export const maxDuration = 60;

export async function POST() {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Trigger the AI agent workflow on the FastAPI backend
    const backendUrl =
      process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8000";
    const apiKey = process.env.BACKEND_API_KEY;

    let backendStatus: number | null = null;
    let backendMessage = "backend not reachable";

    try {
      const response = await fetch(`${backendUrl}/api/agents/trigger`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-Key": apiKey || "",
        },
        body: JSON.stringify({
          user_id: session.user.id,
          workflow_type: "full_refresh",
        }),
        signal: AbortSignal.timeout(50000),
      });
      backendStatus = response.status;
      backendMessage = (await response.text()).slice(0, 300);
    } catch (error) {
      backendMessage = `fetch failed: ${error instanceof Error ? error.message : String(error)}`;
      console.error("Backend agent trigger error:", error);
    }

    const ok =
      backendStatus !== null && backendStatus >= 200 && backendStatus < 300;
    if (!ok) {
      console.error("Backend agent trigger failed:", backendStatus, backendMessage);
    }

    return NextResponse.json(
      {
        success: ok,
        message: ok ? "Refresh initiated" : "Backend trigger failed",
        backendStatus,
        backendMessage,
      },
      { status: ok ? 200 : 502 }
    );
  } catch (error) {
    console.error("Refresh error:", error);
    return NextResponse.json(
      { error: "Failed to initiate refresh" },
      { status: 500 }
    );
  }
}
