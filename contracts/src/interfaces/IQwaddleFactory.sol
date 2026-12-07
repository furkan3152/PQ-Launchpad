// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IQwaddleFactory {
    function vault() external view returns (address);
    function isCollection(address collection) external view returns (bool);
    function protocolPayout() external view returns (address);
    function admin() external view returns (address);
    function isOfficial(address collection) external view returns (bool);
}
