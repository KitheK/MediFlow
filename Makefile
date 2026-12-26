# Each area has its own file in make/. Add an area by adding a file there; never edit this one.
include $(sort $(wildcard make/*.mk))
