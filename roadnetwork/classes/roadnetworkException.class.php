<?php

/**
 * Error of the web service of the module, with a message for the user and an HTTP status.
 *
 * @author    3liz
 * @copyright 2026 3liz
 *
 * @see      https://3liz.com
 *
 * @license    Mozilla Public License 2.0
 */
class roadnetworkException extends Exception
{
    /**
     * Create the error from the key of its message.
     *
     * @param string        $key        Key of the message, without the prefix error. of the dictionary
     * @param int           $status     HTTP status, given by getCode()
     * @param array<string> $parameters Values of the message
     */
    public function __construct($key, $status, $parameters = array())
    {
        parent::__construct(jLocale::get('roadnetwork~dictionary.error.' . $key, $parameters), $status);
    }
}
