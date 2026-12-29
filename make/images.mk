.PHONY: images images-test

IMAGE_TAG ?= test

images-test:
	bash infra/images/test.sh

images:
	docker build --file infra/images/Dockerfile.web --tag mediflow-web:$(IMAGE_TAG) .
	for entry in gateway core-service:core worker pass mpi; do \
		docker build --file infra/images/Dockerfile.rust --build-arg PACKAGE=$${entry%%:*} \
			--tag mediflow-$${entry##*:}:$(IMAGE_TAG) . || exit 1; \
	done
