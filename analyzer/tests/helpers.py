from range_analyzer.schema import Session, order_events


def make_session(events=(), fingerprints=(), device="desktop", **overrides) -> Session:
    base = dict(session_id="s", run_id="r", participant_id=None, started_at="",
                consent_version=None, actor_type="agent", tool="other", tool_version="1",
                config={}, device_class=device)
    session = Session(**{**base, **overrides})
    session.fingerprints = list(fingerprints)
    session.events = order_events(list(events))
    return session


def ev(seq, t, kind, page="/a", trusted=True, **data):
    return {"session_id": "s", "page": page, "seq": seq, "t_ms": t, "type": kind,
            "trusted": trusted, "data": data}


def stream(*items, page="/a"):
    """(t, type, data) triples to rows with consecutive seq."""
    return [ev(i, t, kind, page, **data) for i, (t, kind, data) in enumerate(items)]


def fp(source, name, value, context="main"):
    return {"session_id": "s", "source": source, "category": "x", "name": name,
            "value": value, "context": context, "t_ms": 0}
