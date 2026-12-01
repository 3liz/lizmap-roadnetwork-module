<?php

/**
 * Listener adding the road network tools in the map page of the projects which use them.
 *
 * @author    3liz
 * @copyright 2026 3liz
 *
 * @see      https://3liz.com
 *
 * @license    Mozilla Public License 2.0
 */
class roadnetworkListener extends jEventListener
{
    /**
     * Add the JavaScript, the CSS and the configuration of the road network tools in the map page.
     *
     * Nothing is added if the user does not have the right roadnetwork.use,
     * or if the project does not use the module, see roadnetworkConfig::get().
     *
     * @param jEvent $event The event getMapAdditions, with the parameters repository and project
     */
    public function ongetMapAdditions($event)
    {
        // Right of the user, checked first since it does not need to read the project
        if (!jAcl2::check('roadnetwork.use')) {
            return;
        }

        // Configuration of the project, null if the project does not use the module
        $config = roadnetworkConfig::get($event->repository, $event->project);
        if ($config === null) {
            return;
        }

        // Files of the module
        $js = array(
            jUrl::get('jelix~www:getfile', array('targetmodule' => 'roadnetwork', 'file' => 'road_network.js')),
        );
        $css = array(
            jUrl::get('jelix~www:getfile', array('targetmodule' => 'roadnetwork', 'file' => 'road_network.css')),
        );

        // Configuration given to the script, which is loaded after it (defer), with its texts.
        // The variable lizDict must not be used: it is the dictionary of Lizmap in the map page
        $config = array_merge($config, roadnetworkConfig::dictionary());
        $jscode = array(
            'var roadNetworkConfig = ' . json_encode($config) . ';',
        );

        $event->add(
            array(
                'js' => $js,
                'jscode' => $jscode,
                'css' => $css,
            )
        );
    }
}
