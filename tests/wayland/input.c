// Test helper: inject input into KWin through org_kde_kwin_fake_input.
//   input click X Y   left click at global logical coordinates
//   input key CODE    press and release a Linux evdev key code (1 = Escape)
#include "fake-input-client.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <wayland-client.h>

static struct org_kde_kwin_fake_input *fake;

static void global(void *data, struct wl_registry *registry, uint32_t name, const char *interface, uint32_t version) {
    if (!strcmp(interface, org_kde_kwin_fake_input_interface.name) && version >= 4)
        fake = wl_registry_bind(registry, name, &org_kde_kwin_fake_input_interface, 4);
}
static void remove_global(void *data, struct wl_registry *registry, uint32_t name) {}
static const struct wl_registry_listener listener = {global, remove_global};

int main(int argc, char **argv) {
    struct wl_display *display = wl_display_connect(NULL);
    if (!display || argc < 3) return 2;
    wl_registry_add_listener(wl_display_get_registry(display), &listener, NULL);
    wl_display_roundtrip(display);
    if (!fake) return fprintf(stderr, "No fake input\n"), 3;
    org_kde_kwin_fake_input_authenticate(fake, "cuteforms-test", "UI test");
    if (!strcmp(argv[1], "click") && argc == 4) {
        org_kde_kwin_fake_input_pointer_motion_absolute(fake, wl_fixed_from_int(atoi(argv[2])), wl_fixed_from_int(atoi(argv[3])));
        wl_display_roundtrip(display);
        usleep(100000);
        org_kde_kwin_fake_input_button(fake, 0x110, 1); // BTN_LEFT
        wl_display_roundtrip(display);
        usleep(50000);
        org_kde_kwin_fake_input_button(fake, 0x110, 0);
    } else if (!strcmp(argv[1], "key")) {
        org_kde_kwin_fake_input_keyboard_key(fake, atoi(argv[2]), 1);
        wl_display_roundtrip(display);
        usleep(50000);
        org_kde_kwin_fake_input_keyboard_key(fake, atoi(argv[2]), 0);
    } else return 2;
    wl_display_roundtrip(display);
    wl_display_disconnect(display);
    return 0;
}
