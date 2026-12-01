<?php

use Jelix\Installer\Module\API\InstallHelpers;
use Jelix\Installer\Module\Installer;

/**
 * Installer of the module: right to use the road network tools.
 *
 * @author    3liz
 * @copyright 2026 3liz
 *
 * @see      https://3liz.com
 *
 * @license    Mozilla Public License 2.0
 */
class roadnetworkModuleInstaller extends Installer
{
    /** Group of the rights of the module */
    public const RIGHT_GROUP = 'roadnetwork.grp';

    /** Right to use the road network tools in the map */
    public const RIGHT_USE = 'roadnetwork.use';

    /** Group of users having the right to use the tools */
    public const USER_GROUP = 'roadnetwork_lizmap';

    /**
     * Create the right to use the tools, and a dedicated group of users having it, like the module cadastre.
     *
     * The user admin is added to the group. The administrator then adds the other users to the group,
     * or gives the right to other groups, in the Lizmap administration.
     *
     * @param InstallHelpers $helpers Helpers of the installer
     */
    public function install(InstallHelpers $helpers)
    {
        $helpers->database()->useDbProfile('auth');

        // Group of rights and right, with their labels
        jAcl2DbManager::createRightGroup(self::RIGHT_GROUP, 'roadnetwork~default.right.group.name');
        jAcl2DbManager::createRight(self::RIGHT_USE, 'roadnetwork~default.right.use', self::RIGHT_GROUP);

        // Dedicated group of users, with the right
        jAcl2DbUserGroup::createGroup('Road network Lizmap', self::USER_GROUP);
        jAcl2DbManager::addRight(self::USER_GROUP, self::RIGHT_USE);

        // User admin added to the group
        jAcl2DbUserGroup::addUserToGroup('admin', self::USER_GROUP);
    }
}
