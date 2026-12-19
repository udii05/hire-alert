import logging
from typing import Optional
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.database import get_db
from app.agents.orchestrator import OrchestratorAgent
from app.core.security import verify_api_key

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/agents", tags=["agents"])

# In-process guard so rapid refresh clicks don't start overlapping workflows.
_refresh_running = False


async def _run_workflow(user_id: str, workflow_type: str) -> None:
    """Run the orchestrator in the background with its own DB session."""
    global _refresh_running
    try:
        from app.models.database import async_session

        orchestrator = OrchestratorAgent()
        async with async_session() as db:
            result = await orchestrator.execute(
                db, user_id=user_id, workflow_type=workflow_type
            )
        logger.info(
            "Background workflow %s finished: %s",
            workflow_type,
            result.get("overall_status"),
        )
    except Exception as e:
        logger.error(f"Background workflow failed: {e}", exc_info=True)
    finally:
        _refresh_running = False


class TriggerWorkflow(BaseModel):
    user_id: str
    workflow_type: str = "full_refresh"


class WorkflowStatus(BaseModel):
    job_id: str
    status: str
    progress: Optional[dict] = None


@router.get("/running")
async def refresh_running():
    """Whether a background refresh workflow is currently running.

    The frontend polls this after triggering a refresh so it can wait for the
    pipeline to finish before re-fetching opportunities.
    """
    return {"running": _refresh_running}


@router.post("/trigger")
async def trigger_workflow(
    request: TriggerWorkflow,
    background_tasks: BackgroundTasks,
    _: bool = Depends(verify_api_key),
):
    """Trigger the full AI agent workflow for a user.

    The workflow takes minutes, so it runs in the background and this endpoint
    responds immediately. Existing opportunities are upserted (updated in
    place), new ones are inserted, and expired ones are deactivated.
    """
    global _refresh_running
    if _refresh_running:
        return {
            "success": True,
            "running": True,
            "message": "A refresh is already in progress",
        }
    _refresh_running = True
    background_tasks.add_task(_run_workflow, request.user_id, request.workflow_type)
    return {
        "success": True,
        "running": True,
        "message": "Refresh started",
    }


@router.get("/status/{log_id}")
async def get_workflow_status(
    log_id: str,
    db: AsyncSession = Depends(get_db),
    _: bool = Depends(verify_api_key),
):
    """Get the status of a workflow execution."""
    from sqlalchemy import select
    from app.models.models import AgentLog

    result = await db.execute(select(AgentLog).where(AgentLog.id == log_id))
    log = result.scalar_one_or_none()

    if not log:
        raise HTTPException(status_code=404, detail="Workflow not found")

    return {
        "id": log.id,
        "agent_name": log.agentName,
        "status": log.status,
        "error": log.error,
        "started_at": log.startedAt.isoformat() if log.startedAt else None,
        "completed_at": log.completedAt.isoformat() if log.completedAt else None,
        "output": log.output,
    }


@router.get("/logs")
async def get_recent_logs(
    limit: int = 20,
    db: AsyncSession = Depends(get_db),
):
    """Get recent agent execution logs."""
    from sqlalchemy import select, desc
    from app.models.models import AgentLog

    result = await db.execute(
        select(AgentLog)
        .order_by(desc(AgentLog.startedAt))
        .limit(limit)
    )
    logs = result.scalars().all()

    return {
        "logs": [log.to_dict() for log in logs],
        "total": len(logs),
    }
