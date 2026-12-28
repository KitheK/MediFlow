#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
RUST_IMAGES="gateway core-service:core worker pass mpi"
LIMIT_BYTES=$((50 * 1000 * 1000))

fail() { echo "images-test: $*" >&2; exit 1; }

for file in infra/images/Dockerfile.rust infra/images/Dockerfile.web; do
    last_user=$(grep -E '^USER ' "$file" | tail -n 1 | awk '{print $2}')
    case "$last_user" in
        ""|root|0) fail "$file does not end as a normal user" ;;
    esac
    grep -q 'contents.txt' "$file" || fail "$file has no list of contents"
done
echo "images-test: Dockerfiles end as a normal user and carry a list of contents"

docker info >/dev/null 2>&1 || fail "Docker is not running, so no image was built"

check_image() {
    local tag=$1 limit=$2 user size id path
    user=$(docker image inspect --format '{{.Config.User}}' "$tag")
    case "$user" in
        ""|root|0|0:*|root:*) fail "$tag runs as administrator" ;;
    esac
    if [ -n "$limit" ]; then
        size=$(docker image inspect --format '{{.Size}}' "$tag")
        [ "$size" -lt "$limit" ] || fail "$tag is $size bytes, over the limit of $limit"
    fi
    id=$(docker create --read-only --tmpfs /tmp "$tag")
    case "$tag" in
        mediflow-web:*) path=/usr/share/nginx/html/contents.txt ;;
        *) path=/contents.txt ;;
    esac
    docker cp "$id:$path" - >/dev/null 2>&1 \
        || { docker rm "$id" >/dev/null; fail "$tag has no list of contents"; }
    docker rm "$id" >/dev/null
}

run_read_only() {
    local tag=$1 id state
    id=$(docker run --detach --read-only --tmpfs /tmp --cap-drop ALL \
        --security-opt no-new-privileges "$tag")
    sleep 3
    state=$(docker inspect --format '{{.State.Running}}' "$id")
    docker logs "$id" >&2 || true
    docker rm --force "$id" >/dev/null
    [ "$state" = "true" ] || fail "$tag stopped when run as a normal user on a read-only disk"
}

for entry in $RUST_IMAGES; do
    package=${entry%%:*}
    name=${entry##*:}
    tag=mediflow-$name:test
    docker build --file infra/images/Dockerfile.rust --build-arg PACKAGE="$package" --tag "$tag" .
    check_image "$tag" "$LIMIT_BYTES"
    if [ "$package" = "gateway" ]; then
        run_read_only "$tag"
        echo "images-test: $tag runs on a read-only disk"
    fi
    echo "images-test: $tag is small and not administrator"
done

docker build --file infra/images/Dockerfile.web --tag mediflow-web:test .
check_image mediflow-web:test ""
run_read_only mediflow-web:test
echo "images-test: mediflow-web:test runs on a read-only disk"
