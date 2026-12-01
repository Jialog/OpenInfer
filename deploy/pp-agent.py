"""OpenInfer Linux GPU agent. Requires Python 3.10+, websockets 15 and nvidia-smi."""
import argparse
import csv
import getpass
import http.client
import ipaddress
import json
import os
import platform
import re
import secrets
import shutil
import signal
import socket
import subprocess
import threading
import time
import urllib.request
import uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse
from websockets.sync.client import connect
from websockets.exceptions import WebSocketException


def command(*args):
    return subprocess.check_output(args, text=True, timeout=5).strip()


def inventory(seq, args):
    rows = command("nvidia-smi", "--query-gpu=index,name,memory.total,memory.free,driver_version", "--format=csv,noheader,nounits")
    gpus = []
    for index, name, total, free, driver in csv.reader(rows.splitlines(), skipinitialspace=True):
        gpus.append(dict(id=index, model=name, vendor="NVIDIA", total_bytes=str(int(total)*1048576), available_bytes=str(int(free)*1048576),
                         driver=driver, compute_tflops=None, bandwidth_gbps=None))
    addresses = [dict(interface=dev["ifname"], address=item["local"]) for dev in json.loads(command("ip", "-j", "-4", "addr"))
                 for item in dev["addr_info"] if item["scope"] == "global"]
    memory = dict(re.findall(r"^(MemTotal|MemAvailable):\s+(\d+)", Path("/proc/meminfo").read_text(), re.M))
    data = dict(sequence=seq, agent_version="openinfer-pp/2", openinfer_revision="2", os="linux", arch=platform.machine(),
                machine_model=socket.gethostname(), cpu_model=platform.processor(), memory_total_bytes=str(int(memory["MemTotal"])*1024),
                memory_available_bytes=str(int(memory["MemAvailable"])*1024), disk_available_bytes=str(shutil.disk_usage(".").free),
                control_plane_reserved_bytes=None, gpus=gpus, addresses=addresses, python_executables=[], engines=[], prepared_versions=[])
    listeners = command("ss", "-Hlntp").splitlines()
    if args.role == "worker":
        for line in listeners:
            if "rpc-server" in line and line.split()[3].endswith(":"+str(args.port)):
                bound = line.split()[3].rsplit(":", 1)[0]
                ips = [a["address"] for a in addresses if bound in ("*", "0.0.0.0", a["address"])]
                if ips:
                    data["pipeline"] = dict(role="worker", addresses=ips, port=args.port)
                break
    else:
        peer, port = args.peer.split(":")
        for line in listeners:
            if '"llama-server"' not in line or not line.split()[3].endswith(":"+str(args.port)):
                continue
            pid = re.search(r"pid=(\d+)", line).group(1)
            if any(row.split()[0]=="ESTAB" and row.split()[4]==args.peer and ("pid="+pid+",") in row for row in command("ss","-Hntp").splitlines()):
                data["pipeline"] = dict(role="service", peer=peer, port=int(port))
            break
    return data


def save(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".tmp")
    with open(temp, "w") as out:
        json.dump(data, out)
    temp.replace(path)


def run(args):
    path = args.state.expanduser()
    boot = str(uuid.uuid4())
    if path.exists():
        account = json.loads(path.read_text())
        if account["origin"] != args.origin:
            raise ValueError("State belongs to another origin")
    else:
        account = dict(origin=args.origin, key=secrets.token_urlsafe(32))
        save(path, account)
    if "device_id" not in account:
        token = getpass.getpass("One-time enrollment token: ")
        body = dict(enrollment_token=token, credential=account["key"], agent_boot_id=boot, inventory=inventory(1,args))
        request = urllib.request.Request(args.origin+"/api/v1/device/enroll", data=json.dumps(body).encode(),
                                         headers={"Content-Type":"application/json","User-Agent":"OpenInfer-Agent/2"})
        with urllib.request.urlopen(request, timeout=12) as response:
            account["device_id"] = json.load(response)["device_id"]
        save(path, account)
    seq = 1
    while True:
        try:
            with connect("wss"+args.origin[5:]+"/api/v1/ws/device", subprotocols=["openinfer.device.v1"],
                         additional_headers={"Authorization":"Bearer "+account["key"],"X-OpenInfer-Device-Id":account["device_id"]},
                         user_agent_header="OpenInfer-Agent/2",open_timeout=10,close_timeout=2) as ws:
                hello=json.loads(ws.recv(timeout=10))
                connection=hello["payload"]["connection_id"]
                seq+=1
                def send(kind,payload):
                    ws.send(json.dumps(dict(v=1,type=kind,message_id=str(uuid.uuid4()),connection_id=connection,
                                            device_id=account["device_id"],sent_at=datetime.now(timezone.utc).isoformat().replace("+00:00","Z"),payload=payload)))
                send("reconcile",dict(agent_boot_id=boot,inventory=inventory(seq,args),instances=[],commands=[],requests=[]))
                if json.loads(ws.recv(timeout=10))["type"]!="reconciled":
                    raise ValueError("Device reconciliation failed")
                next_report=time.monotonic()+8
                tasks={}
                lock=threading.Lock()
                try:
                    while True:
                        if time.monotonic()>=next_report:
                            seq+=1
                            send("heartbeat",dict(agent_boot_id=boot,inventory=inventory(seq,args),instances=[]))
                            next_report=time.monotonic()+8
                        try:
                            event=json.loads(ws.recv(timeout=max(.01,next_report-time.monotonic())))
                        except TimeoutError:
                            continue
                        kind=event["type"]
                        if kind=="inference.request" and args.role=="service":
                            with lock:
                                if len(tasks)>=4:
                                    ws.send(json.dumps(dict(type="inference.error",id=event["id"])))
                                    continue
                                conn=http.client.HTTPConnection("127.0.0.1",args.port,timeout=120)
                                tasks[event["id"]]=conn
                            threading.Thread(target=relay,args=(ws,conn,event,tasks,lock),daemon=True).start()
                        elif kind=="inference.cancel":
                            with lock:
                                abort(tasks.get(event["id"]))
                        elif kind=="error":
                            raise ValueError("Control plane rejected device report")
                finally:
                    with lock:
                        for conn in tasks.values():
                            abort(conn)
        except (OSError, ValueError, WebSocketException, subprocess.SubprocessError) as error:
            print("Device connection interrupted:", type(error).__name__, flush=True)
            time.sleep(3)


def abort(conn):
    if conn and conn.sock:
        try:
            conn.sock.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass


def relay(ws,conn,event,tasks,lock):
    key=event["id"]
    def frame(kind,**fields):
        ws.send(json.dumps(dict(type="inference."+kind,id=key,**fields)))
    try:
        path=event["path"]
        if path=="/health":
            conn.request("GET",path)
        elif path=="/v1/chat/completions":
            conn.request("POST",path,json.dumps(event["body"]),{"Content-Type":"application/json"})
        else:
            raise ValueError("Unknown inference operation")
        response=conn.getresponse()
        frame("headers",status=response.status)
        while line:=response.readline(256*1024):
            frame("data",text=line.decode())
        frame("end")
    except (OSError, ValueError, http.client.HTTPException, WebSocketException):
        try:
            frame("error")
        except WebSocketException:
            pass
    finally:
        conn.close()
        with lock:
            tasks.pop(key,None)


if __name__=="__main__":
    os.umask(0o077)
    parser=argparse.ArgumentParser()
    parser.add_argument("--origin",required=True)
    parser.add_argument("--role",choices=("service","worker"),required=True)
    parser.add_argument("--port",required=True,type=int)
    parser.add_argument("--peer",help="Private IPv4:port of the RPC worker used by llama-server")
    parser.add_argument("--state",type=Path,default=Path("~/.config/openinfer/device.json"))
    args=parser.parse_args()
    url=urlparse(args.origin)
    if url.scheme!="https" or not url.hostname or url.path not in ("","/") or url.query or url.fragment or url.username or not 0<args.port<65536:
        parser.error("Expected an HTTPS origin and valid TCP port")
    args.origin=args.origin.rstrip("/")
    if args.role=="service":
        if not args.peer or not re.fullmatch(r"[\d.]+:\d+",args.peer):
            parser.error("Serving device requires --peer IPv4:port")
        ip,port=args.peer.split(":")
        ipaddress.IPv4Address(ip)
        if not 0<int(port)<65536:
            parser.error("Invalid RPC port")
    run(args)
