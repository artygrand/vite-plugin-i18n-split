<?php

return [
    ['label' => 'menu_settings', 'route' => 'settings'],
    ...array_map(fn ($group) => ['label' => "settings_group_{$group}"], ['general', 'billing']),
];
