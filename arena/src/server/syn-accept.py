"""Accepts the connections of the direct entry and hands each one to the site with the SYN packet it began with.

Linux keeps that packet for a listener that asks for it (TCP_SAVE_SYN, since 4.3), and only the process that accepted the
connection can read it. Node cannot ask, so this small child does. It needs no privilege: no raw socket, no capture.
It reads nothing of what the visitor sends, keeps nothing, and ends when its parent does.

Usage (started by net.mjs only): syn-accept.py HOST PORT, with Node's IPC channel in NODE_CHANNEL_FD.
"""
import errno, json, os, socket, sys, threading, time

TCP_INFO, TCP_SAVE_SYN, TCP_SAVED_SYN = 11, 27, 28

channel = socket.socket(fileno=int(os.environ["NODE_CHANNEL_FD"]))


def tell(message, fds=()):
    data = json.dumps(message).encode() + b"\n"
    sent = socket.send_fds(channel, [data], fds) if fds else 0
    channel.sendall(data[sent:])


def follow_parent():
    while channel.recv(65536):  # acknowledgements; the end of the channel is the end of the parent
        pass
    os._exit(0)


def option(connection, name, size):
    try:
        return connection.getsockopt(socket.IPPROTO_TCP, name, size).hex()
    except OSError:
        return ""


def main():
    host, port = sys.argv[1], int(sys.argv[2])
    listener = socket.socket(socket.AF_INET6 if ":" in host else socket.AF_INET)
    try:
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        if ":" in host:
            listener.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
        listener.setsockopt(socket.IPPROTO_TCP, TCP_SAVE_SYN, 1)
        listener.bind((host, port))
        listener.listen(256)
    except OSError as error:
        tell({"cmd": "arena-failed", "error": str(error)})
        return
    tell({"cmd": "arena-listening", "port": listener.getsockname()[1]})
    threading.Thread(target=follow_parent, daemon=True).start()
    while True:
        try:
            connection, _ = listener.accept()
        except OSError as error:
            if error.errno in (errno.EMFILE, errno.ENFILE, errno.ENOBUFS, errno.ENOMEM):
                time.sleep(0.1)
            continue
        with connection:
            # NODE_HANDLE is how Node itself passes sockets between processes.
            tell({"cmd": "NODE_HANDLE", "type": "net.Native",
                  "msg": {"syn": option(connection, TCP_SAVED_SYN, 512), "info": option(connection, TCP_INFO, 128)}},
                 [connection.fileno()])


try:
    main()
except (BrokenPipeError, ConnectionResetError, KeyboardInterrupt):
    pass
