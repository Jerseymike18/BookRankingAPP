"""
account_deletion.py — keeps a deleted reader deleted (hosted app only).
======================================================================
db_write.delete_reader erases the rows. What makes that stick is here, because for a
while after the erase two things could still write rows for the reader:

  * ANOTHER DEVICE. Access tokens are checked locally (auth.py), so a phone that was
    signed in keeps a working token until it expires, even with the account gone.
  * A BACKGROUND JOB (a re-prediction, page counts, an import) that began before.

So a deletion first leaves a marker, `deleted:<user_id>` in app_state. auth.py refuses a
marked reader's token, and cache_sync's sweep erases again for the first hour, which
catches whatever a job wrote late. The marker is an account id with no name, email or
book attached, and it expires after a week: the longest a Supabase token can last.

auth.py asks on EVERY request, so the check reads a set in memory, never the database.
Workers tell each other through cache_sync (scope SCOPE), and each reloads the set when
it starts and on every sweep.
"""
import logging
import time

log = logging.getLogger("uvicorn.error")

SCOPE = "deleted"            # cache_sync scope; its "user" is always EVERYONE
EVERYONE = "all"
_PREFIX = "deleted:"
BLOCK_S = 7 * 86400.0
SWEEP_FOR_S = 3600.0

_blocked: set = set()


def is_blocked(user_id):
    return user_id in _blocked


def reload():
    """Re-read the markers. {user_id: when they were deleted}."""
    global _blocked
    import db_write
    marks = {k[len(_PREFIX):]: float(v)
             for k, v in db_write.app_state_prefix(_PREFIX).items()}
    _blocked = set(marks)
    return marks


def _announce():
    import cache_sync
    reload()
    cache_sync.publish(SCOPE, EVERYONE)


def block(user_id):
    import db_write
    db_write.app_state_put(_PREFIX + user_id, str(time.time()), ttl_s=BLOCK_S)
    _announce()


def unblock(user_id):
    """Let them back in: the deletion didn't finish, and they need to try again."""
    import db_write
    db_write.app_state_delete(_PREFIX + user_id)
    _announce()


def sweep():
    """Erase again for anyone deleted in the last hour. Called by cache_sync."""
    import db_write
    for user_id, when in reload().items():
        if time.time() - when < SWEEP_FOR_S:
            db_write.delete_reader(user_id)
