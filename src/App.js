
import React from 'react';
import { BrowserRouter as Router,Routes, Route } from 'react-router-dom';
import './App.css';
import LogData from './Screens/components/LogData';
import FetchData from './Screens/components/ApiData';
import CLIData from './Screens/components/CLIData';
import LogDetail from './Screens/components/LogDetail';
import SetDataFormat from './Screens/components/SetDataFormat';
import DailyReport from './Screens/components/DailyReport';

import DiagnosticsTool from './Screens/components/DiagnosticsTool';
import LogDataNewProtocol from './Screens/components/LogDataNewProtocol';
import SetDataFormatNewProtocol from './Screens/components/SetDataFormatNewProtocol';
import FrequencyTable from './Screens/components/FrequencyTable';
import RouteTitle from './Screens/components/RouteTitle';
import setAPIData from './Screens/components/SetApiData';
import DataRetrivel from './Screens/components/DataRetrivel';
import SNMPSearchTool from './Screens/components/SNMPSearchTool';
import JsonUploader from './Screens/components/JsonUploader';
import GeneratePhotos from './Screens/components/GeneratePhotos';
import ModifiedSetDataFormat from './Screens/components/ModifiedSetDataFormat';



function App() {

	
	return (
	<Router>
		<RouteTitle/>
		<Routes>
				<Route exact path='/' Component={LogData}></Route>			
       			
				
				<Route exact path='/diagnosticstool' Component={DiagnosticsTool}></Route>
				<Route exact path='/logData' Component={LogData}></Route>
				<Route exact path='/logDataNewProtocol' Component={LogDataNewProtocol}></Route>		
				<Route exact path='/apiData' Component={FetchData}></Route>	
				<Route exact path='/cliData' Component={CLIData}></Route>
				<Route exact path='/setDataFormat' Component={SetDataFormat}></Route>
				<Route exact path='/SetDataFormatNewProtocol' Component={SetDataFormatNewProtocol}></Route>
				<Route exact path='/dailyReport' Component={DailyReport}></Route>
				<Route exact path='/logDataDetail' Component={LogDetail}></Route>
				<Route exact path='/frequencyTable' Component={FrequencyTable}></Route>
				<Route exact path='/setAPIData' Component={setAPIData}></Route>
				<Route exact path='/dataRetrivel' Component={DataRetrivel}></Route>
				<Route exact path='/SNMP' Component={SNMPSearchTool}></Route>
				<Route exact path='/JSONUpload' Component={JsonUploader}></Route>
				<Route exact path='/saveData' Component={GeneratePhotos}></Route>
				<Route exact path='/modifiedSetData' Component={ModifiedSetDataFormat}></Route>
		</Routes>
	</Router>
	//  <OAModule/>
	// <AutoSuggestTextbox/>
// 	<div>
// 	<AutoSuggestTextbox
// 	  initialSuggestions={['192.168.1.170', '10.100.102.138', '10.100.102.23']}
	 
// 	  placeholder_name={"Enter IP Address"}
// 	/>
// 	{/* Render additional instances with different props */}
//   </div>
);
}


export default App;
