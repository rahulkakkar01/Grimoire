"""Tasks, the scratch pad and the person's name, kept together in workspace.json beside the notes."""

import json
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, HTTPException
from fastapi import Path as UrlPath
from pydantic import BaseModel, Field, StringConstraints

import notes

router = APIRouter(prefix="/api/workspace")

TaskId = Annotated[str, UrlPath(pattern=notes.ID_PATTERN)]
TaskTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]

SAMPLES = [("Open Grimoire for the first time", True), ("Add a book you're reading", False), ("Write a note about it", False)]


class About(BaseModel):
    """Only the fields that are sent get changed."""

    name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=60)] | None = None
    scratch: str | None = Field(default=None, max_length=200_000)


class NewTask(BaseModel):
    title: TaskTitle
    note: Annotated[str, Field(pattern=notes.ID_PATTERN)] | None = None


class TaskChange(BaseModel):
    title: TaskTitle | None = None
    done: bool | None = None


def new_task(title: str, done: bool = False, note: str | None = None) -> dict:
    return {"id": str(uuid4()), "title": title, "done": done, "note": note, "created": notes.now()}


def read() -> dict:
    try:
        return json.loads((notes.home() / "workspace.json").read_text(encoding="utf-8"))
    except FileNotFoundError:
        return write({"name": None, "scratch": "", "tasks": [new_task(*sample) for sample in SAMPLES]})


def write(workspace: dict) -> dict:
    notes.write_json(notes.home() / "workspace.json", workspace)
    return workspace


def find(workspace: dict, task_id: str) -> dict:
    for task in workspace["tasks"]:
        if task["id"] == task_id:
            return task
    raise HTTPException(404, "This task no longer exists.")


@router.get("")
def get_workspace() -> dict:
    with notes.lock:
        return read()


@router.patch("")
def change_about(about: About) -> dict:
    with notes.lock:
        return write(read() | about.model_dump(exclude_none=True))


@router.post("/tasks")
def add_task(task: NewTask) -> dict:
    with notes.lock:
        workspace = read()
        workspace["tasks"].append(new_task(task.title, note=task.note))
        return write(workspace)


@router.patch("/tasks/{task_id}")
def change_task(task_id: TaskId, change: TaskChange) -> dict:
    with notes.lock:
        workspace = read()
        find(workspace, task_id).update(change.model_dump(exclude_none=True))
        return write(workspace)


@router.delete("/tasks/{task_id}")
def remove_task(task_id: TaskId) -> dict:
    with notes.lock:
        workspace = read()
        workspace["tasks"].remove(find(workspace, task_id))
        return write(workspace)
