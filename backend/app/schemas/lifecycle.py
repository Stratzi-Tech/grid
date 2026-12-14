"""Request and response models for project lifecycle tracking."""

from datetime import date, datetime
from typing import List, Literal, Optional

from pydantic import BaseModel, Field, field_validator

StageState = Literal["not_started", "in_progress", "done", "blocked", "skipped"]


# The teams a stage can belong to. Anything else is refused, so a module's team
# progress and who may edit it always refer to one of these.
TEAMS = ("Product", "Design", "Development", "QA")
_TEAM_ALIASES = {"account": "Product"}


def normalize_team(value: Optional[str]) -> Optional[str]:
    """The canonical team for a stored or submitted value, or None if it is not one.

    Stages saved before the team list was fixed may say "Account", which is Product now.
    """
    text = (value or "").strip().lower()
    if not text:
        return None
    if text in _TEAM_ALIASES:
        return _TEAM_ALIASES[text]
    return next((team for team in TEAMS if team.lower() == text), None)


def _clean(value: Optional[str], field: str) -> Optional[str]:
    if value is None:
        return None
    value = value.strip()
    if not value:
        raise ValueError(f"{field} cannot be empty")
    return value


class PersonOut(BaseModel):
    """A person on a stage: the email is the identity, the name is for reading."""
    email: str
    name: str


class StageOut(BaseModel):
    key: str
    # The short name the team says out loud; the plain name sits under it.
    codename: Optional[str] = None
    name: str
    team: Optional[str] = None
    description: Optional[str] = None
    position: int
    # A checkpoint worth flagging on the route (handoff, delivery).
    is_milestone: bool = False
    state: StageState
    # Streams running side by side in this stage; each keeps its own record.
    tracks: List[str] = []
    assignees: List[PersonOut] = []
    target_date: Optional[date] = None
    note: Optional[str] = None
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    # Whole days spent in this stage, including a run still in progress.
    days: int = 0
    is_overdue: bool = False
    # A not started / in progress / done set by hand, held until a module next moves.
    is_pinned: bool = False
    # So a card can show there is something to read without loading it.
    remark_count: int = 0
    attachment_count: int = 0
    # Where the stage's modules stand. The stage's own state is read off these.
    modules_total: int = 0
    modules_in_progress: int = 0
    modules_done: int = 0
    modules_blocked: int = 0


TeamStatus = Literal["not_started", "in_progress", "done", "blocked"]


class StageModuleTeamOut(BaseModel):
    team: str
    status: TeamStatus = "not_started"


class ModuleOut(BaseModel):
    id: int
    name: str
    assignees: List[PersonOut] = []
    done: bool = False
    done_at: Optional[datetime] = None
    position: int = 0
    # Each team that has pulled this module into its stage, and where it has got to.
    teams: List[StageModuleTeamOut] = []
    # How many stages have imported this module, so removing it can say what goes with it.
    stage_count: int = 0


class LifecycleEvent(BaseModel):
    action: str
    stage_key: Optional[str] = None
    stage_name: Optional[str] = None
    field: Optional[str] = None
    old_value: Optional[str] = None
    new_value: Optional[str] = None
    note: Optional[str] = None
    actor: str
    actor_name: Optional[str] = None
    at: datetime


class LifecycleSummary(BaseModel):
    total_days: int = 0
    stages_done: int = 0
    stages_total: int = 0
    modules_done: int = 0
    modules_total: int = 0
    started_on: Optional[date] = None
    delivered_on: Optional[date] = None


class LifecycleOut(BaseModel):
    project_id: int
    project_name: str
    project_key: str
    stages: List[StageOut]
    current_stage: Optional[str] = None
    modules: List[ModuleOut] = []
    summary: LifecycleSummary
    can_edit: bool = False


class StageUpdate(BaseModel):
    """Any subset of a stage's own fields; only what is sent is changed."""
    # Any state can be set by hand. Blocked and skipped hold until released; the
    # others hold until the stage's modules next move, then the modules decide.
    state: Optional[StageState] = None
    # Hand a blocked or skipped stage back to its modules.
    release: bool = False
    # The whole list, not a delta: the picker sends what the stage should end up with.
    assignees: Optional[List[str]] = Field(None, max_length=20)
    target_date: Optional[date] = None
    note: Optional[str] = Field(None, max_length=2000)
    # Set by hand when a project was already running before it was tracked here.
    # Moving a stage still fills these in on its own.
    started_at: Optional[date] = None
    completed_at: Optional[date] = None
    # Sent explicitly to clear a field that is otherwise left alone.
    clear: List[Literal["assignees", "target_date", "note", "started_at", "completed_at"]] = []


class StageIn(BaseModel):
    """One stage when the flow itself is being edited."""
    key: Optional[str] = Field(None, max_length=64)
    codename: Optional[str] = Field(None, max_length=40)
    name: str = Field(..., max_length=120)
    is_milestone: bool = False
    team: Optional[str] = Field(None, max_length=60)
    description: Optional[str] = Field(None, max_length=500)

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        return _clean(value, "name")

    @field_validator("team")
    @classmethod
    def _team(cls, value: Optional[str]) -> Optional[str]:
        if value is None or not value.strip():
            return None
        team = normalize_team(value)
        if team is None:
            raise ValueError(f"team must be one of: {', '.join(TEAMS)}")
        return team


class FlowIn(BaseModel):
    """Replaces the project's stage list, in order."""
    stages: List[StageIn] = Field(..., min_length=1, max_length=30)


class AdvanceIn(BaseModel):
    """Finishes `stage_key` and starts the next stage still to be done.

    The key is sent rather than inferred so a click on a screen that has gone
    stale is rejected instead of quietly moving a different stage.
    """
    stage_key: str = Field(..., max_length=80)


class ModuleIn(BaseModel):
    name: str = Field(..., max_length=200)
    assignees: Optional[List[str]] = Field(None, max_length=20)

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        return _clean(value, "name")


class ModuleUpdate(BaseModel):
    name: Optional[str] = Field(None, max_length=200)
    # The whole list, not a delta: the picker sends what the module should end up with.
    assignees: Optional[List[str]] = Field(None, max_length=20)
    done: Optional[bool] = None
    clear: List[Literal["assignees"]] = []

    @field_validator("name")
    @classmethod
    def _name(cls, value: Optional[str]) -> Optional[str]:
        return _clean(value, "name")


class ModuleOrder(BaseModel):
    module_ids: List[int] = Field(..., max_length=200)


# ---------- what a stage carries: remarks, files and links ----------

class StageRemarkOut(BaseModel):
    id: int
    stage_key: str
    # Which stream of the stage this belongs to, or None when it has no streams.
    track: Optional[str] = None
    body: str
    author_email: str
    author_name: Optional[str] = None
    created_at: datetime


class RemarkIn(BaseModel):
    body: str = Field(..., max_length=4000)
    track: Optional[str] = Field(None, max_length=40)

    @field_validator("body")
    @classmethod
    def _body(cls, value: str) -> str:
        return _clean(value, "remark")


class StageAttachmentOut(BaseModel):
    id: int
    stage_key: str
    track: Optional[str] = None
    # "file" is stored by us and downloaded back; "link" points somewhere else.
    kind: Literal["file", "link"]
    label: str
    url: Optional[str] = None
    content_type: Optional[str] = None
    size_bytes: Optional[int] = None
    added_by: str
    added_by_name: Optional[str] = None
    created_at: datetime


class LinkIn(BaseModel):
    """A document that lives somewhere else: Figma, Drive, a shared doc."""
    url: str = Field(..., max_length=2000)
    label: Optional[str] = Field(None, max_length=200)
    track: Optional[str] = Field(None, max_length=40)

    @field_validator("url")
    @classmethod
    def _url(cls, value: str) -> str:
        value = _clean(value, "link") or ""
        if not value.startswith(("http://", "https://")):
            raise ValueError("Enter a link starting with http:// or https://")
        return value


class StageDetailOut(BaseModel):
    """Everything hanging off one stage, loaded when its panel is opened."""
    stage_key: str
    remarks: List[StageRemarkOut] = []
    attachments: List[StageAttachmentOut] = []




class LifecycleActive(BaseModel):
    """Which projects have a lifecycle under way, for marking them in a list."""
    project_ids: List[int] = []


# ---------- modules inside one stage ----------

class StageModuleTicketOut(BaseModel):
    """A ticket linked to a module in a stage. Shown for reference: it does not change the module's status."""
    id: int
    key: str
    title: str
    status: str
    # From the shared categoriser, so "Done" here means what it means everywhere.
    category: str
    done: bool = False


class StageModuleTicketIn(BaseModel):
    ticket_id: int


class StageModuleOut(BaseModel):
    # "g<id>" for a global module, "l<id>" for one made in this stage: how it is addressed.
    ref: str
    id: int
    stage_key: str
    name: str
    # Set for a global module; None when the module lives only in this stage.
    global_module_id: Optional[int] = None
    is_local: bool = True
    # The stage's team, and where it has got to on this module.
    team: Optional[str] = None
    status: TeamStatus = "not_started"
    # Every module carries its own due date in every stage.
    deadline: Optional[date] = None
    is_overdue: bool = False
    # When the module was added (the global one, or the stage-only one). None on old rows.
    created_at: Optional[datetime] = None
    # The tickets linked to this module in this stage, in the order they were added.
    tickets: List[StageModuleTicketOut] = []


class RemovedStageModule(BaseModel):
    """A global module taken out of this stage, which can be put back."""
    global_module_id: int
    name: str


class StageModulesOut(BaseModel):
    stage_key: str
    team: Optional[str] = None
    # False when the caller is not assigned to this stage's team.
    can_edit: bool = True
    modules: List[StageModuleOut] = []
    removed: List[RemovedStageModule] = []


class StageModuleIn(BaseModel):
    """Put a removed global module back (`global_module_id`), or create a local one (`name`)."""
    global_module_id: Optional[int] = None
    name: Optional[str] = Field(None, max_length=200)


class StageModuleUpdate(BaseModel):
    name: Optional[str] = Field(None, max_length=200)
    status: Optional[TeamStatus] = None
    deadline: Optional[date] = None
    clear: List[Literal["deadline"]] = []
