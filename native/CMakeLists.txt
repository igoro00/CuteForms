cmake_minimum_required(VERSION 3.21)
project(QtForms LANGUAGES CXX)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

find_package(Qt6 6.8 REQUIRED COMPONENTS Core Gui Widgets UiTools)
add_executable(qtf-host host/main.cpp)
target_link_libraries(qtf-host PRIVATE Qt6::Widgets Qt6::UiTools)

add_executable(qtf-preview renderer/main.cpp)
target_link_libraries(qtf-preview PRIVATE Qt6::Widgets)
