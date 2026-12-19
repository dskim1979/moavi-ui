#!/usr/bin/env python3
"""MOAVI 쿠버네티스 — 인터넷이 없는 곳에 설치할 묶음 만들기

인터넷이 되는 PC 에서 실행합니다 (Python 3.8 이상이면 되고, 따로 설치할 것은 없습니다).
  python3 kube-offline-bundle.py                    # k3s 안정판(stable)
  python3 kube-offline-bundle.py v1.37.4+k3s1       # k3s 버전을 정해서
  python3 kube-offline-bundle.py rke2               # RKE2 안정판
  python3 kube-offline-bundle.py v1.37.4+rke2r1     # RKE2 버전을 정해서
  python3 kube-offline-bundle.py rke2 --no-velero   # 백업 도구 Velero 를 빼고
  python3 kube-offline-bundle.py --no-metallb       # 외부 주소(로드밸런서) MetalLB 를 빼고

받는 것 (amd64):
  - k3s  : 실행 파일·이미지 묶음·설치 스크립트          github.com/k3s-io/k3s (Apache-2.0)
  - RKE2 : 설치 파일·해시 목록·기본 부품과 네트워크(canal) 이미지·설치 스크립트
                                                       github.com/rancher/rke2 (Apache-2.0)
  - kube-vip 이미지                                    ghcr.io/kube-vip/kube-vip (Apache-2.0)
  - Velero 차트와 이미지 2개 (백업, 빼려면 --no-velero)  github.com/vmware-tanzu/velero (Apache-2.0)
  - MetalLB 차트와 이미지 2개 (외부 주소, 빼려면 --no-metallb)
                                                       github.com/metallb/metallb (Apache-2.0)
공식 해시와 비교한 뒤 moavi-<k3s|rke2>-<버전>.tar 하나로 묶습니다. 이 파일을 MOAVI 화면
(쿠버네티스 > 새로 만들기 > 인터넷이 없는 곳에 설치)에서 올리세요.
"""
import hashlib, json, os, re, shutil, sys, tarfile, tempfile, time, urllib.parse, urllib.request

KUBE_VIP = "v1.3.2"  # moavi/overlay/src/lib/moavi/kube/build/plan.ts 의 KUBE_VIP 와 같아야 함
# 배포판마다: 버전 채널, 내려받는 곳, 설치 스크립트, 버전 모양, 묶음에 넣을 것 (묶음 안 이름 → 공식 파일 이름)
#  moavi/overlay/src/lib/moavi/kube/build/plan.ts 의 BUNDLE_FILES · RKE2_BUNDLE_FILES 와 같아야 함
DISTROS = {
    "k3s": {
        "channels": "https://update.k3s.io/v1-release/channels",
        "release": "https://github.com/k3s-io/k3s/releases/download/{v}/{name}",
        "script": "https://raw.githubusercontent.com/k3s-io/k3s/{v}/install.sh",
        "version": re.compile(r"^v1\.\d{1,3}\.\d{1,3}\+k3s\d{1,2}$"),
        "files": (("k3s", "k3s"), ("images.tar.zst", "k3s-airgap-images-amd64.tar.zst")),
    },
    "rke2": {
        "channels": "https://update.rke2.io/v1-release/channels",
        "release": "https://github.com/rancher/rke2/releases/download/{v}/{name}",
        "script": "https://raw.githubusercontent.com/rancher/rke2/{v}/install.sh",
        "version": re.compile(r"^v1\.\d{1,3}\.\d{1,3}\+rke2r\d{1,2}$"),
        "files": tuple((n, n) for n in ("rke2.linux-amd64.tar.gz", "rke2-images-core.linux-amd64.tar.zst", "rke2-images-canal.linux-amd64.tar.zst")),
    },
}
# moavi/overlay/src/lib/moavi/kube/helm/catalog.ts 의 VELERO 와 같아야 함 (차트 버전·이미지)
VELERO = {"chart": "12.2.6", "images": ("docker.io/velero/velero:v1.18.2", "docker.io/velero/velero-plugin-for-aws:v1.14.5")}
VELERO_REPO = "https://vmware-tanzu.github.io/helm-charts"
# moavi/overlay/src/lib/moavi/kube/build/lb.ts 의 LB_CHART 와 같아야 함. BGP 부품(frr-k8s)은 쓰지 않으므로 이미지는 둘
METALLB = {"chart": "0.16.2", "images": ("quay.io/metallb/controller:v0.16.2", "quay.io/metallb/speaker:v0.16.2")}
METALLB_REPO = "https://metallb.github.io/metallb"
# 레지스트리마다: API 주소, 받기 토큰을 주는 곳
REGISTRIES = {
    "ghcr.io": ("https://ghcr.io/v2", "https://ghcr.io/token?service=ghcr.io&scope=repository:{repo}:pull"),
    "docker.io": ("https://registry-1.docker.io/v2", "https://auth.docker.io/token?service=registry.docker.io&scope=repository:{repo}:pull"),
    "quay.io": ("https://quay.io/v2", "https://quay.io/v2/auth?service=quay.io&scope=repository:{repo}:pull"),
}
INDEX = "application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json"
MANIFEST = "application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json"


class KeepLoginHome(urllib.request.HTTPRedirectHandler):
    """레지스트리 토큰을 넘겨받은 저장소(S3 등)로 보내지 않음"""

    def redirect_request(self, req, *a):
        new = super().redirect_request(req, *a)
        if new and urllib.parse.urlsplit(new.full_url).netloc != urllib.parse.urlsplit(req.full_url).netloc:
            new.headers.pop("Authorization", None)
        return new


opener = urllib.request.build_opener(KeepLoginHome)


def get(url, headers=None):
    return opener.open(urllib.request.Request(url, headers={"User-Agent": "moavi-offline-bundle", **(headers or {})}), timeout=60)


def read(url, headers=None):
    with get(url, headers) as r:
        return r.read()


def download(url, path, label, headers=None):
    """받으면서 해시를 계산"""
    h, done, shown = hashlib.sha256(), 0, 0.0
    with get(url, headers) as r, open(path, "wb") as f:
        total = int(r.headers.get("Content-Length") or 0)
        while True:
            b = r.read(1 << 20)
            if not b:
                break
            f.write(b)
            h.update(b)
            done += len(b)
            if sys.stdout.isatty() and time.time() - shown > 0.5:
                shown = time.time()
                print(f"\r  {label}: {done >> 20}/{total >> 20} MB", end="", flush=True)
    if total and done != total:
        raise SystemExit(f"\n{label}: 받다가 끊겼습니다. 다시 실행하세요.")
    print(f"\r  {label}: {done >> 20} MB 받음          ")
    return h.hexdigest()


def digest(data):
    return "sha256:" + hashlib.sha256(data).hexdigest()


def image_tar(refs, out, work):
    """레지스트리에서 amd64 이미지를 받아 OCI 묶음 하나로 (k3s·RKE2 가 뜰 때 읽음). refs: 'docker.io/velero/velero:v1.18.2' 꼴"""
    blobs = os.path.join(work, "blobs")
    os.makedirs(blobs)
    files, manifests, texts = {}, [], {}
    for ref in refs:
        host, rest = ref.split("/", 1)
        repo, tag = rest.rsplit(":", 1)
        label = repo.rsplit("/", 1)[-1]
        api, token_url = REGISTRIES[host]
        token = json.loads(read(token_url.format(repo=repo)))["token"]
        api, auth = f"{api}/{repo}", {"Authorization": f"Bearer {token}"}
        raw = read(f"{api}/manifests/{tag}", {**auth, "Accept": f"{INDEX}, {MANIFEST}"})
        m = json.loads(raw)
        if "manifests" in m:
            one = next((x for x in m["manifests"] if x.get("platform", {}).get("architecture") == "amd64" and x["platform"].get("os") == "linux"), None)
            if not one:
                raise SystemExit(f"{label}: amd64 이미지가 없습니다.")
            raw = read(f"{api}/manifests/{one['digest']}", {**auth, "Accept": MANIFEST})
            if digest(raw) != one["digest"]:
                raise SystemExit(f"{label}: 이미지 해시가 다릅니다.")
            m = json.loads(raw)
        for i, b in enumerate([m["config"], *m["layers"]]):
            if b["digest"] in files:
                continue
            path = os.path.join(blobs, str(len(files)))
            if "sha256:" + download(f"{api}/blobs/{b['digest']}", path, f"{label} {i + 1}/{len(m['layers']) + 1}", auth) != b["digest"]:
                raise SystemExit(f"{label}: 이미지 해시가 다릅니다.")
            files[b["digest"]] = path
        manifests.append({"mediaType": m.get("mediaType", "application/vnd.oci.image.manifest.v1+json"), "digest": digest(raw), "size": len(raw),
                          "annotations": {"io.containerd.image.name": ref, "org.opencontainers.image.ref.name": tag}})
        texts["blobs/sha256/" + digest(raw)[7:]] = raw
    texts["oci-layout"] = json.dumps({"imageLayoutVersion": "1.0.0"}).encode()
    texts["index.json"] = json.dumps({"schemaVersion": 2, "manifests": manifests}).encode()
    with tarfile.open(out, "w") as t:
        for n, data in texts.items():
            path = os.path.join(work, "text")
            with open(path, "wb") as f:
                f.write(data)
            t.add(path, n, filter=plain)
        for d, path in files.items():
            t.add(path, "blobs/sha256/" + d[7:], filter=plain)
    shutil.rmtree(blobs)


def file_sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def chart(repo, name, want, path):
    """차트 저장소 목록(index.yaml)에 적힌 해시와 비교하며 받음"""
    index = read(f"{repo}/index.yaml").decode()
    m = re.search(r"\n    digest: ([0-9a-f]{64})\n(?:    .*\n)*?    urls:\n    - (\S*/" + re.escape(name) + "-" + re.escape(want) + r"\.tgz)\n", index)
    if not m:
        raise SystemExit(f"{name} 차트 {want} 를 찾지 못했습니다.")
    if download(m.group(2), path, f"{name} 차트 {want}") != m.group(1):
        raise SystemExit(f"{name} 차트: 해시가 다릅니다. 다시 실행하세요.")
    return m.group(1)


def velero_chart(path):
    return chart(VELERO_REPO, "velero", VELERO["chart"], path)


def plain(info):
    info.uid = info.gid = 0
    info.uname = info.gname = "root"
    info.mode = 0o644
    return info


def main():
    args = [a for a in sys.argv[1:] if a not in ("--no-velero", "--no-metallb")]
    with_velero = "--no-velero" not in sys.argv[1:]
    with_metallb = "--no-metallb" not in sys.argv[1:]
    want = args[0] if args else "stable"
    if want in ("-h", "--help"):
        raise SystemExit(__doc__)
    distro = "rke2" if want == "rke2" or "+rke2r" in want else "k3s"
    d = DISTROS[distro]
    if want in ("stable", "rke2"):
        want = next(c["latest"] for c in json.loads(read(d["channels"]))["data"] if c["name"] == "stable")
    if not d["version"].match(want):
        raise SystemExit("버전은 v1.37.4+k3s1 또는 v1.37.4+rke2r1 처럼 적으세요.")
    v = urllib.parse.quote(want, safe="")
    out = f"moavi-{distro}-{want}.tar"
    print(f"{'RKE2' if distro == 'rke2' else 'k3s'} {want} 설치 묶음을 만듭니다.")
    work = tempfile.mkdtemp(prefix="moavi-bundle-", dir=".")
    try:
        sums = {}
        sum_text = read(d["release"].format(v=v, name="sha256sum-amd64.txt"))
        for line in sum_text.decode().splitlines():
            p = line.split()
            if len(p) == 2:
                sums[p[1].lstrip("*")] = p[0]
        got = {}
        for name, theirs in d["files"]:
            got[name] = download(d["release"].format(v=v, name=theirs), os.path.join(work, name), name)
            if got[name] != sums.get(theirs):
                raise SystemExit(f"{theirs}: 공식 해시와 다릅니다. 다시 실행하세요.")
        if distro == "rke2":
            # RKE2 설치 스크립트가 노드에서 이 목록으로 설치 파일을 다시 확인함
            with open(os.path.join(work, "sha256sum-amd64.txt"), "wb") as f:
                f.write(sum_text)
            got["sha256sum-amd64.txt"] = hashlib.sha256(sum_text).hexdigest()
        got["install.sh"] = download(d["script"].format(v=v), os.path.join(work, "install.sh"), "install.sh")
        image_tar([f"ghcr.io/kube-vip/kube-vip:{KUBE_VIP}"], os.path.join(work, "kube-vip.tar"), work)
        got["kube-vip.tar"] = file_sha(os.path.join(work, "kube-vip.tar"))
        extra = {}
        if with_velero:
            got["velero-chart.tgz"] = velero_chart(os.path.join(work, "velero-chart.tgz"))
            image_tar(VELERO["images"], os.path.join(work, "velero.tar"), work)
            got["velero.tar"] = file_sha(os.path.join(work, "velero.tar"))
            extra["velero"] = {"chart": VELERO["chart"], "images": list(VELERO["images"])}
        if with_metallb:
            got["metallb-chart.tgz"] = chart(METALLB_REPO, "metallb", METALLB["chart"], os.path.join(work, "metallb-chart.tgz"))
            image_tar(METALLB["images"], os.path.join(work, "metallb.tar"), work)
            got["metallb.tar"] = file_sha(os.path.join(work, "metallb.tar"))
            extra["metallb"] = {"chart": METALLB["chart"], "images": list(METALLB["images"])}
        with open(os.path.join(work, "bundle.json"), "w") as f:
            json.dump({"version": want, "distro": distro, "arch": "amd64", "kubeVip": KUBE_VIP, **extra, "sha256": got}, f, indent=1)
        with tarfile.open(out + ".part", "w") as t:
            for name in ("bundle.json", *got):
                t.add(os.path.join(work, name), name, filter=plain)
        os.replace(out + ".part", out)
    finally:
        shutil.rmtree(work, ignore_errors=True)
    print(f"\n{out} ({os.path.getsize(out) >> 20} MB) 을 만들었습니다. MOAVI 화면에서 올리세요.")
    print("노드의 운영체제 이미지(예: Ubuntu 24.04 클라우드 이미지)는 따로 받아 Proxmox 의 '가져오기(Import)' 저장소에 올려야 합니다.")


if __name__ == "__main__":
    main()
