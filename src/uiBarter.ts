/*
Copyright 2014 darkf

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
*/

// Bartering screen barrel. See wiki/ts-split-refactor.md →
// "Per-file split proposals" §21.

export { uiGetAmount, uiSwapItem } from './uiBarter/swap.js'
export { activeBarter, barterMerchantNow, uiBarterMode } from './uiBarter/screen.js'
export type { BarterControl } from './uiBarter/screen.js'
