"""Home-replacement tooling.

This package is deliberately separate from the standalone launcher. Nothing in
it runs during a build, and nothing in it is packaged into the `.wgt`.

The modules are split so the dangerous parts are small and testable:

- ``schema``     read-only SQLite inspection and logical snapshots
- ``guards``     model/firmware/app-id/baseline validation and drift checks
- ``baseline``   build a baseline report from a captured database
- ``transform``  produce a candidate database; offline, no TV
- ``probe``      read-only device snapshot orchestration
- ``preflight``  host-side go/no-go analysis of a snapshot
- ``backup``     verified offline recovery bundle; host-side, no TV
- ``sdb``        the single place that talks to sdb (read-only in this phase)
"""

__version__ = "0.1.0"
