from __future__ import annotations

from typing import Literal, NotRequired, TypedDict


ValidationSeverity = Literal["INFO", "WARNING", "ERROR"]


class ValidationIssue(TypedDict):
    code: str
    severity: ValidationSeverity
    message: str
    field: NotRequired[str]
    page: NotRequired[int]
    relatedEntityId: NotRequired[str]


class ValidationResult(TypedDict):
    valid: bool
    issues: list[ValidationIssue]


def validation_issue(
    severity: ValidationSeverity,
    code: str,
    message: str,
    *,
    field: str | None = None,
    page: int | None = None,
    related_entity_id: str | None = None,
) -> ValidationIssue:
    issue: ValidationIssue = {"severity": severity, "code": code, "message": message}
    if field is not None:
        issue["field"] = field
    if page is not None:
        issue["page"] = page
    if related_entity_id is not None:
        issue["relatedEntityId"] = related_entity_id
    return issue


def validation_result(issues: list[ValidationIssue]) -> ValidationResult:
    return {
        "valid": not any(issue["severity"] == "ERROR" for issue in issues),
        "issues": issues,
    }
