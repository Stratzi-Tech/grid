"""GRID-148: a cancelled epic must report 'cancelled', not 'completed'."""
from app.routes.epics import _EPIC_STATUS_TO_BOARD_NAME, _api_status_from_board_name


def test_cancelled_flag_wins_over_done_board_status():
    assert _api_status_from_board_name("Done", True) == "cancelled"
    assert _api_status_from_board_name("In Progress", True) == "cancelled"


def test_done_without_flag_is_completed():
    assert _api_status_from_board_name("Done") == "completed"


def test_cancelled_is_not_mapped_to_a_board_status():
    assert "cancelled" not in _EPIC_STATUS_TO_BOARD_NAME
