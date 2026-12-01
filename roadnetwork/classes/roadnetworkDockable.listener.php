<?php

/**
 * Listener adding the mini-dock of the road network tools in the map page of the projects which use them.
 *
 * @author    3liz
 * @copyright 2026 3liz
 *
 * @see      https://3liz.com
 *
 * @license    Mozilla Public License 2.0
 */
class roadnetworkDockableListener extends jEventListener
{
    /** Id of the mini-dock, used by the script road_network.js */
    public const DOCK_ID = 'road_network';

    /**
     * Add the mini-dock of the road network tools: the form of the references.
     *
     * Nothing is added if the user does not have the right roadnetwork.use,
     * or if the project does not use the module, see roadnetworkConfig::get().
     *
     * @param jEvent $event The event mapMiniDockable, with the parameters repository and project
     */
    public function onmapMiniDockable($event)
    {
        // Right of the user, checked first since it does not need to read the project
        if (!jAcl2::check('roadnetwork.use')) {
            return;
        }

        // Only for the projects using the module
        if (roadnetworkConfig::get($event->repository, $event->project) === null) {
            return;
        }

        // Mini-dock with the form of the template, and the road icon of Lizmap in the menu
        $dock = new lizmapMapDockItem(
            self::DOCK_ID,
            jLocale::get('roadnetwork~dictionary.dock.title'),
            array('roadnetwork~road_network_dock', array()),
            50
        );
        $dock->icon = '<span class="icon"><i class="icon-road icon-white"></i></span>';
        $event->add($dock);
    }
}
