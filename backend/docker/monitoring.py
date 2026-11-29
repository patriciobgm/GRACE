import os
import signal
import subprocess
import sys
from threading import Event


def main():
    interval = int(os.environ["GRACE_MONITOR_INTERVAL_SECONDS"])
    if interval < 1:
        raise ValueError("GRACE_MONITOR_INTERVAL_SECONDS must be positive")

    stop = Event()
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    print(f"Monitoring runs every {interval} seconds.")
    while not stop.wait(interval):
        result = subprocess.run([sys.executable, "manage.py", "run_monitoring"], check=False)
        if result.returncode:
            print(f"Monitoring exited with code {result.returncode}. It will retry on the next interval.")


if __name__ == "__main__":
    main()
